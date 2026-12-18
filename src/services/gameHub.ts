import * as signalR from '@microsoft/signalr';
import type {
  HubConnectionState,
  RoomDetail,
  RoundSummary,
} from '../types';
import { getSpeedMs } from '../utils/format';
import { USE_MOCK } from './apiClient';
import {
  buildRoomDetail,
  checkBotWinnersAfterCall,
  finalizeMockRound,
  getActiveMockUser,
  getMockDb,
  saveMockDb,
} from './mockDatabase';

export interface NumberCalledEvent {
  roomCode: string;
  number: number;
  calledNumbers: number[];
}

export interface PlayerKinhFailedEvent {
  roomCode: string;
  userId: string;
  displayName: string;
  eliminated: boolean;
}

export interface GameHubHandlers {
  onConnectionStateChange?: (state: HubConnectionState) => void;
  onRoomUpdated?: (room: RoomDetail) => void;
  onNumberCalled?: (event: NumberCalledEvent) => void;
  onPlayerKinhFailed?: (event: PlayerKinhFailedEvent) => void;
  onRoundEnded?: (summary: RoundSummary) => void;
  onKicked?: (reason: string) => void;
  onRoomClosed?: (reason: string) => void;
}

export interface IGameHubClient {
  connect(roomCode: string, handlers: GameHubHandlers): Promise<void>;
  disconnect(roomCode?: string): Promise<void>;
  simulateReconnect?(): void;
}

/**
 * Bản thật dùng @microsoft/signalr kết nối tới /hubs/game (cùng origin, cookie same-origin).
 * Tự động reconnect và tham gia lại đúng group phòng sau khi có mạng trở lại.
 */
class RealSignalRGameHub implements IGameHubClient {
  private connection: signalR.HubConnection | null = null;
  private activeRoomCode: string | null = null;

  async connect(roomCode: string, handlers: GameHubHandlers): Promise<void> {
    await this.disconnect();
    this.activeRoomCode = roomCode.toUpperCase();
    handlers.onConnectionStateChange?.('connecting');

    const conn = new signalR.HubConnectionBuilder()
      .withUrl('/hubs/game', { withCredentials: true })
      .withAutomaticReconnect([0, 2000, 5000, 10000])
      .configureLogging(signalR.LogLevel.Warning)
      .build();

    conn.on('RoomUpdated', (room: RoomDetail) => handlers.onRoomUpdated?.(room));
    conn.on('NumberCalled', (ev: NumberCalledEvent) => handlers.onNumberCalled?.(ev));
    conn.on('PlayerKinhFailed', (ev: PlayerKinhFailedEvent) =>
      handlers.onPlayerKinhFailed?.(ev)
    );
    conn.on('RoundEnded', (summary: RoundSummary) => handlers.onRoundEnded?.(summary));
    conn.on('PlayerKicked', (reason: string) => handlers.onKicked?.(reason));
    conn.on('RoomClosed', (reason: string) => handlers.onRoomClosed?.(reason));

    conn.onreconnecting(() => {
      handlers.onConnectionStateChange?.('reconnecting');
    });

    conn.onreconnected(async () => {
      handlers.onConnectionStateChange?.('connected');
      if (this.activeRoomCode) {
        try {
          await conn.invoke('JoinRoomGroup', this.activeRoomCode);
        } catch {
          // Server sẽ đồng bộ lại ở lần gọi REST kế tiếp
        }
      }
    });

    conn.onclose(() => {
      handlers.onConnectionStateChange?.('disconnected');
    });

    this.connection = conn;
    await conn.start();
    handlers.onConnectionStateChange?.('connected');
    await conn.invoke('JoinRoomGroup', this.activeRoomCode);
  }

  async disconnect(roomCode?: string): Promise<void> {
    const conn = this.connection;
    const code = roomCode ?? this.activeRoomCode;
    this.connection = null;
    this.activeRoomCode = null;
    if (!conn) return;

    try {
      if (code && conn.state === signalR.HubConnectionState.Connected) {
        await conn.invoke('LeaveRoomGroup', code.toUpperCase());
      }
    } catch {
      // Bỏ qua lỗi khi đóng kết nối
    }
    await conn.stop();
  }
}

/**
 * Bản Mock chạy vòng lặp hô số tự động và kiểm tra bot thắng KINH.
 */
class MockGameHub implements IGameHubClient {
  private activeRoomCode: string | null = null;
  private handlers: GameHubHandlers = {};
  private callTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private offlineHandler: (() => void) | null = null;
  private onlineHandler: (() => void) | null = null;

  async connect(roomCode: string, handlers: GameHubHandlers): Promise<void> {
    await this.disconnect();
    this.activeRoomCode = roomCode.toUpperCase();
    this.handlers = handlers;

    handlers.onConnectionStateChange?.('connecting');
    await new Promise((r) => setTimeout(r, 120));
    handlers.onConnectionStateChange?.('connected');

    this.setupNetworkListeners();
    this.syncLoopWithRoomState();
  }

  private setupNetworkListeners(): void {
    if (typeof window === 'undefined') return;
    this.offlineHandler = () => {
      this.stopTimers();
      this.handlers.onConnectionStateChange?.('reconnecting');
    };
    this.onlineHandler = () => {
      this.handlers.onConnectionStateChange?.('connected');
      this.syncLoopWithRoomState();
    };
    window.addEventListener('offline', this.offlineHandler);
    window.addEventListener('online', this.onlineHandler);
  }

  private teardownNetworkListeners(): void {
    if (typeof window === 'undefined') return;
    if (this.offlineHandler) {
      window.removeEventListener('offline', this.offlineHandler);
      this.offlineHandler = null;
    }
    if (this.onlineHandler) {
      window.removeEventListener('online', this.onlineHandler);
      this.onlineHandler = null;
    }
  }

  simulateReconnect(): void {
    this.stopTimers();
    this.handlers.onConnectionStateChange?.('reconnecting');
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = window.setTimeout(() => {
      this.handlers.onConnectionStateChange?.('connected');
      const db = getMockDb();
      const user = getActiveMockUser(db);
      const room = db.rooms.find((r) => r.summary.code === this.activeRoomCode);
      if (room) {
        this.handlers.onRoomUpdated?.(buildRoomDetail(room, user?.id ?? null));
      }
      this.syncLoopWithRoomState();
    }, 1800);
  }

  syncLoopWithRoomState(): void {
    this.stopTimers();
    if (!this.activeRoomCode || typeof window === 'undefined') return;

    const db = getMockDb();
    const room = db.rooms.find((r) => r.summary.code === this.activeRoomCode);
    if (!room || room.summary.status !== 'playing') return;

    if (room.summary.callMode === 'auto') {
      const intervalMs = getSpeedMs(room.summary.callSpeed);
      this.callTimer = window.setInterval(() => {
        this.tickAutoCall();
      }, intervalMs);
    }
  }

  private tickAutoCall(): void {
    if (!this.activeRoomCode) return;
    const db = getMockDb();
    const user = getActiveMockUser(db);
    const room = db.rooms.find((r) => r.summary.code === this.activeRoomCode);
    if (!room || room.summary.status !== 'playing') {
      this.stopTimers();
      return;
    }

    if (room.remainingNumbers.length === 0) {
      const summary = finalizeMockRound(db, room, []);
      this.stopTimers();
      this.handlers.onRoundEnded?.(summary);
      return;
    }

    const nextNum = room.remainingNumbers.shift()!;
    room.calledNumbers.push(nextNum);
    saveMockDb(db);

    this.handlers.onNumberCalled?.({
      roomCode: room.summary.code,
      number: nextNum,
      calledNumbers: [...room.calledNumbers],
    });
    this.handlers.onRoomUpdated?.(buildRoomDetail(room, user?.id ?? null));

    const botWinners = checkBotWinnersAfterCall(db, room);
    if (botWinners.length > 0 && room.roundSummary) {
      this.stopTimers();
      saveMockDb(db);
      this.handlers.onRoundEnded?.(room.roundSummary);
    }
  }

  private stopTimers(): void {
    if (typeof window === 'undefined') return;
    if (this.callTimer !== null) {
      window.clearInterval(this.callTimer);
      this.callTimer = null;
    }
  }

  async disconnect(): Promise<void> {
    this.stopTimers();
    this.teardownNetworkListeners();
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.activeRoomCode = null;
    this.handlers.onConnectionStateChange?.('disconnected');
  }
}

export const gameHub: IGameHubClient = USE_MOCK
  ? new MockGameHub()
  : new RealSignalRGameHub();
