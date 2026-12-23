import * as signalR from '@microsoft/signalr';
import type {
  HubConnectionState,
  RoomDetail,
  RoundSummary,
  RoundWinner,
} from '../types';
import { getSpeedMs } from '../utils/format';
import { USE_MOCK, ServiceError } from './apiClient';
import { ensureAnonymousAuth, isFirebaseConfigured } from './firebase';
import {
  callNextNumberFirestore,
  finalizeExhaustedRoundFirestore,
  roomExistsInFirestore,
  subscribeRoomLiteFirestore,
  type FirestoreRoomLiteUpdate,
} from './firebaseRoomStore';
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
  onRoomLiteUpdated?: (update: FirestoreRoomLiteUpdate) => void;
  onNumberCalled?: (event: NumberCalledEvent) => void;
  onPlayerKinhFailed?: (event: PlayerKinhFailedEvent) => void;
  onWinnersAdded?: (newWinners: RoundWinner[], summary: RoundSummary) => void;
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
  private firestoreUnsub: (() => void) | null = null;
  private lastKnownCalledLen = 0;
  private lastKnownStatus: string | null = null;
  private lastKnownMatchId: string | null = null;
  private lastKnownWinnerIds: Set<string> = new Set();
  private isFirestoreRoom = false;
  private autoCallInFlight = false;

  async connect(roomCode: string, handlers: GameHubHandlers): Promise<void> {
    await this.disconnect();
    this.activeRoomCode = roomCode.toUpperCase();
    this.handlers = handlers;
    this.lastKnownCalledLen = 0;
    this.lastKnownStatus = null;
    this.lastKnownMatchId = null;
    this.lastKnownWinnerIds = new Set();
    this.isFirestoreRoom = false;

    handlers.onConnectionStateChange?.('connecting');
    this.setupNetworkListeners();

    const db = getMockDb();
    const localRoom = db.rooms.find(
      (r) => r.summary.code.toUpperCase() === this.activeRoomCode
    );
    const isLocalBot = Boolean(localRoom && localRoom.summary.hostId.startsWith('bot_'));

    if (isFirebaseConfigured && !isLocalBot && this.activeRoomCode) {
      // Nếu phòng không có trong local mock DB, bỏ qua bước roomExistsInFirestore để tiết kiệm 1 read/người
      const existsRemote = localRoom
        ? await roomExistsInFirestore(this.activeRoomCode)
        : true;
      if (existsRemote && this.activeRoomCode) {
        this.isFirestoreRoom = true;
        const fbUser = await ensureAnonymousAuth();
        const viewerId = fbUser?.uid ?? getActiveMockUser(db)?.id ?? null;
        let hasNotifiedConnected = false;

        this.firestoreUnsub = subscribeRoomLiteFirestore(
          this.activeRoomCode,
          viewerId,
          {
            onUpdate: (lite) => {
              const prevLen = this.lastKnownCalledLen;
              const prevStatus = this.lastKnownStatus;
              const called = lite.calledNumbers;
              if (
                lite.room.status === 'waiting' ||
                (lite.matchId && lite.matchId !== this.lastKnownMatchId) ||
                called.length < prevLen
              ) {
                this.lastKnownWinnerIds = new Set();
              }
              this.lastKnownCalledLen = called.length;
              this.lastKnownStatus = lite.room.status;
              this.lastKnownMatchId = lite.matchId;

              const isFirstSnapshot = !hasNotifiedConnected;
              if (!hasNotifiedConnected) {
                hasNotifiedConnected = true;
                handlers.onConnectionStateChange?.('connected');
              }

              handlers.onRoomLiteUpdated?.(lite);

              if (!isFirstSnapshot && called.length > prevLen && called.length > 0) {
                const newest = called[called.length - 1]!;
                handlers.onNumberCalled?.({
                  roomCode: lite.room.code,
                  number: newest,
                  calledNumbers: [...called],
                });
              }

              if (lite.roundSummary && lite.roundSummary.winners.length > 0) {
                const added = lite.roundSummary.winners.filter(
                  (w) => !this.lastKnownWinnerIds.has(w.userId)
                );
                if (added.length > 0) {
                  for (const w of added) {
                    this.lastKnownWinnerIds.add(w.userId);
                  }
                  if (!isFirstSnapshot && lite.room.status === 'playing') {
                    handlers.onWinnersAdded?.(added, lite.roundSummary);
                  }
                }
              }

              if (
                lite.room.status === 'finished' &&
                prevStatus !== 'finished' &&
                lite.roundSummary
              ) {
                this.stopTimers();
                handlers.onRoundEnded?.(lite.roundSummary);
              }

              // Chỉ Chủ phòng mới kích hoạt vòng lặp hô số tự động để không bị gọi trùng
              if (
                viewerId &&
                lite.room.hostId === viewerId &&
                lite.room.status === 'playing' &&
                lite.room.callMode === 'auto'
              ) {
                this.ensureFirestoreAutoCallLoop(
                  lite.room.code,
                  getSpeedMs(lite.room.callSpeed)
                );
              } else {
                this.stopTimers();
              }
            },
            onKicked: () => {
              this.stopTimers();
              handlers.onKicked?.('Bạn đã bị mời khỏi phòng.');
            },
            onRoomDeleted: () => {
              this.stopTimers();
              handlers.onRoomClosed?.('Chủ phòng đã kết thúc phòng chơi.');
            },
            onError: () => {
              hasNotifiedConnected = false;
              handlers.onConnectionStateChange?.('reconnecting');
            },
          }
        );
        return;
      }
    }

    await new Promise((r) => setTimeout(r, 120));
    handlers.onConnectionStateChange?.('connected');
    this.syncLoopWithRoomState();
  }

  private ensureFirestoreAutoCallLoop(roomCode: string, intervalMs: number): void {
    if (this.callTimer !== null || typeof window === 'undefined') return;
    this.callTimer = window.setInterval(() => {
      if (this.lastKnownStatus !== 'playing') {
        this.stopTimers();
        return;
      }
      if (this.autoCallInFlight) return;
      this.autoCallInFlight = true;
      void callNextNumberFirestore(roomCode)
        .catch((err: unknown) => {
          const code = err instanceof ServiceError ? err.code : '';
          if (
            code === 'POOL_EXHAUSTED' ||
            (err instanceof Error && err.message.includes('90 số'))
          ) {
            this.stopTimers();
            void finalizeExhaustedRoundFirestore(roomCode);
            return;
          }
          if (
            code === 'INVALID_STATE' ||
            code === 'ROOM_NOT_FOUND' ||
            code === 'FORBIDDEN' ||
            code === 'UNAUTHORIZED'
          ) {
            this.stopTimers();
          }
        })
        .finally(() => {
          this.autoCallInFlight = false;
        });
    }, intervalMs);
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
      if (this.isFirestoreRoom) return;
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
    if (this.isFirestoreRoom) return;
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
      for (const w of botWinners) {
        this.lastKnownWinnerIds.add(w.userId);
      }
      saveMockDb(db);
      this.handlers.onRoomUpdated?.(buildRoomDetail(room, user?.id ?? null));
      const updatedStatus: string = room.summary.status;
      if (updatedStatus === 'finished') {
        this.stopTimers();
        this.handlers.onRoundEnded?.(room.roundSummary);
      } else {
        this.handlers.onWinnersAdded?.(botWinners, room.roundSummary);
      }
    }
  }

  private stopTimers(): void {
    this.autoCallInFlight = false;
    if (typeof window === 'undefined') return;
    if (this.callTimer !== null) {
      window.clearInterval(this.callTimer);
      this.callTimer = null;
    }
  }

  async disconnect(): Promise<void> {
    this.stopTimers();
    if (this.firestoreUnsub) {
      this.firestoreUnsub();
      this.firestoreUnsub = null;
    }
    this.teardownNetworkListeners();
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.isFirestoreRoom = false;
    this.activeRoomCode = null;
    this.handlers.onConnectionStateChange?.('disconnected');
  }
}

export const gameHub: IGameHubClient = USE_MOCK
  ? new MockGameHub()
  : new RealSignalRGameHub();
