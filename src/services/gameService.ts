import { checkRowWin, generateUniqueTickets } from '../game/rules';
import type {
  ClaimKinhRequest,
  ClaimKinhResult,
  GameStateSnapshot,
} from '../types';
import { USE_MOCK, ServiceError, apiRequest } from './apiClient';
import { ensureAnonymousAuth, isFirebaseConfigured } from './firebase';
import {
  callNextNumberFirestore,
  callNumberFirestore,
  claimKinhFirestore,
  getRoomFirestore,
  resetForNewRoundFirestore,
  syncMarkedNumbersFirestore,
} from './firebaseRoomStore';
import {
  buildRoomDetail,
  checkBotWinnersAfterCall,
  collectRoomTicketSignatures,
  getActiveMockUser,
  getMockDb,
  recordMockWinners,
  saveMockDb,
  syncRoomPlayerSnapshot,
} from './mockDatabase';

export interface IGameService {
  getGameState(code: string): Promise<GameStateSnapshot>;
  claimKinh(code: string, req: ClaimKinhRequest): Promise<ClaimKinhResult>;
  callNumber(code: string, number: number): Promise<number>;
  callNextNumber(code: string): Promise<number>;
  resetForNewRound(code: string): Promise<void>;
  syncMarkedNumbers(code: string, markedNumbers: number[]): Promise<void>;
}

class RealGameService implements IGameService {
  getGameState(code: string): Promise<GameStateSnapshot> {
    return apiRequest<GameStateSnapshot>(
      `/api/rooms/${encodeURIComponent(code)}/game`
    );
  }

  claimKinh(code: string, req: ClaimKinhRequest): Promise<ClaimKinhResult> {
    return apiRequest<ClaimKinhResult>(
      `/api/rooms/${encodeURIComponent(code)}/game/kinh`,
      {
        method: 'POST',
        body: JSON.stringify(req),
      }
    );
  }

  callNumber(code: string, number: number): Promise<number> {
    return apiRequest<number>(
      `/api/rooms/${encodeURIComponent(code)}/game/call-number`,
      {
        method: 'POST',
        body: JSON.stringify({ number }),
      }
    );
  }

  callNextNumber(code: string): Promise<number> {
    return apiRequest<number>(
      `/api/rooms/${encodeURIComponent(code)}/game/call-next`,
      { method: 'POST' }
    );
  }

  resetForNewRound(code: string): Promise<void> {
    return apiRequest<void>(
      `/api/rooms/${encodeURIComponent(code)}/game/new-round`,
      { method: 'POST' }
    );
  }

  async syncMarkedNumbers(code: string, markedNumbers: number[]): Promise<void> {
    try {
      await apiRequest<void>(
        `/api/rooms/${encodeURIComponent(code)}/game/marks`,
        {
          method: 'PUT',
          body: JSON.stringify({ markedNumbers }),
        }
      );
    } catch {
      // Đã có bản sao cục bộ trong localStorage làm dự phòng nếu endpoint chưa sẵn sàng
    }
  }
}

function isLocalBotHostedRoom(code: string): boolean {
  const db = getMockDb();
  const normalized = code.trim().toUpperCase();
  const room = db.rooms.find((r) => r.summary.code.toUpperCase() === normalized);
  return Boolean(room && room.summary.hostId.startsWith('bot_'));
}

class MockGameService implements IGameService {
  async getGameState(code: string): Promise<GameStateSnapshot> {
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const remote = await getRoomFirestore(code, user?.id ?? null);
      if (remote) return remote.gameState;
    }
    const room = db.rooms.find(
      (r) => r.summary.code.toUpperCase() === code.trim().toUpperCase()
    );
    if (!room) {
      throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
    }
    return buildRoomDetail(room, user?.id ?? null).gameState;
  }

  async claimKinh(code: string, req: ClaimKinhRequest): Promise<ClaimKinhResult> {
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        return claimKinhFirestore(code, { ...user, id: fbUser.uid }, req.ticketId);
      }
    }

    const room = db.rooms.find(
      (r) => r.summary.code.toUpperCase() === code.trim().toUpperCase()
    );
    if (!room) throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
    if (room.summary.hostId === user.id) {
      throw new ServiceError(
        'Chủ phòng chỉ điều phối và chọn số, không tham gia báo KINH.',
        'HOST_CANNOT_CLAIM_KINH',
        403
      );
    }
    if (room.summary.status === 'finished') {
      return {
        valid: false,
        reason: 'Ván đấu đã kết thúc.',
        eliminated: false,
        summary: room.roundSummary ?? undefined,
      };
    }
    if (room.summary.status !== 'playing') {
      throw new ServiceError('Ván đấu chưa bắt đầu hoặc đã kết thúc.', 'INVALID_STATE', 400);
    }
    if (room.eliminatedUserIds.includes(user.id)) {
      throw new ServiceError('Bạn đã bị loại khỏi ván đấu này.', 'PLAYER_ELIMINATED', 403);
    }

    const tickets = room.ticketsByUser[user.id] ?? [];
    const targetTicket = tickets.find((t) => t.id === req.ticketId) ?? tickets[0];
    if (!targetTicket) {
      throw new ServiceError('Không tìm thấy tờ Lô Tô hợp lệ.', 'TICKET_NOT_FOUND', 404);
    }

    const check = checkRowWin(targetTicket, room.calledNumbers);
    if (!check.hasWin) {
      let eliminated = false;
      if (room.kickOnFalseKinh) {
        eliminated = true;
        if (!room.eliminatedUserIds.includes(user.id)) {
          room.eliminatedUserIds.push(user.id);
        }
        const player = room.players.find((p) => p.userId === user.id);
        if (player) player.isEliminated = true;
      }
      syncRoomPlayerSnapshot(room, user.id);
      saveMockDb(db);
      return {
        valid: false,
        reason: 'Chưa có hàng nào đủ 5 số đã được hô.',
        eliminated,
      };
    }

    const existingSummary = room.roundSummary;
    const alreadyWon =
      existingSummary &&
      (!room.matchId ||
        !existingSummary.matchId ||
        existingSummary.matchId === room.matchId) &&
      existingSummary.winners.some((w) => w.userId === user.id);
    if (alreadyWon && existingSummary) {
      return {
        valid: true,
        eliminated: false,
        winners: existingSummary.winners,
        summary: existingSummary,
      };
    }

    const firstRowIdx = check.winningRows[0] ?? 0;
    const winningNumbers = (targetTicket.grid[firstRowIdx] ?? [])
      .filter((n): n is number => n !== null)
      .sort((a, b) => a - b);

    const winner = {
      userId: user.id,
      displayName: user.displayName,
      avatarId: user.avatarId,
      ticketId: targetTicket.id,
      winningRows: check.winningRows,
      winningNumbers,
      coinsRewarded: 120,
    };

    const summary = recordMockWinners(db, room, [winner]);
    saveMockDb(db);

    return {
      valid: true,
      eliminated: false,
      winners: summary.winners,
      summary,
    };
  }

  async callNumber(code: string, number: number): Promise<number> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        return callNumberFirestore(code, number);
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);

    const room = db.rooms.find(
      (r) => r.summary.code.toUpperCase() === code.trim().toUpperCase()
    );
    if (!room) throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
    if (room.summary.hostId !== user.id) {
      throw new ServiceError('Chỉ chủ phòng mới có quyền chọn số.', 'FORBIDDEN', 403);
    }
    if (room.summary.status !== 'playing') {
      throw new ServiceError('Ván đấu chưa diễn ra hoặc đã dừng.', 'INVALID_STATE', 400);
    }
    if (!Number.isInteger(number) || number < 1 || number > 90) {
      throw new ServiceError('Số được chọn phải từ 1 đến 90.', 'INVALID_NUMBER', 400);
    }
    if (room.calledNumbers.includes(number)) {
      throw new ServiceError(`Số ${number} đã được chọn trước đó.`, 'NUMBER_ALREADY_CALLED', 409);
    }

    room.remainingNumbers = room.remainingNumbers.filter((n) => n !== number);
    room.calledNumbers.push(number);
    checkBotWinnersAfterCall(db, room);
    saveMockDb(db);
    return number;
  }

  async callNextNumber(code: string): Promise<number> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        return callNextNumberFirestore(code);
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    const room = db.rooms.find(
      (r) => r.summary.code.toUpperCase() === code.trim().toUpperCase()
    );
    if (!room) throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
    if (room.summary.hostId !== user.id) {
      throw new ServiceError('Chỉ chủ phòng mới có quyền hô số.', 'FORBIDDEN', 403);
    }
    if (room.summary.status !== 'playing') {
      throw new ServiceError('Ván đấu chưa diễn ra.', 'INVALID_STATE', 400);
    }
    if (room.remainingNumbers.length === 0) {
      throw new ServiceError('Đã hô hết toàn bộ 90 số.', 'POOL_EXHAUSTED', 400);
    }

    const nextNum = room.remainingNumbers.shift()!;
    room.calledNumbers.push(nextNum);
    checkBotWinnersAfterCall(db, room);
    saveMockDb(db);
    return nextNum;
  }

  async resetForNewRound(code: string): Promise<void> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        await resetForNewRoundFirestore(code);
        return;
      }
    }
    const db = getMockDb();
    const room = db.rooms.find(
      (r) => r.summary.code.toUpperCase() === code.trim().toUpperCase()
    );
    if (!room) throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);

    room.summary.status = 'waiting';
    room.calledNumbers = [];
    room.remainingNumbers = [];
    room.matchId = null;
    room.startedAt = null;
    room.eliminatedUserIds = [];
    room.roundSummary = null;
    room.ticketsByUser = {};
    room.candidateTicketsByUser = {};

    for (const p of room.players) {
      p.isEliminated = false;
      p.isReady = true;
      room.markedByUser[p.userId] = [];
      if (p.isHost) {
        p.ticketCount = 0;
        room.ticketsByUser[p.userId] = [];
        room.candidateTicketsByUser[p.userId] = [];
      } else {
        p.ticketCount = 1;
        const used = collectRoomTicketSignatures(room);
        room.ticketsByUser[p.userId] = generateUniqueTickets(1, used);
        room.candidateTicketsByUser[p.userId] = [];
      }
      syncRoomPlayerSnapshot(room, p.userId);
    }

    saveMockDb(db);
  }

  async syncMarkedNumbers(code: string, markedNumbers: number[]): Promise<void> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        await syncMarkedNumbersFirestore(code, markedNumbers);
        return;
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) return;
    const room = db.rooms.find(
      (r) => r.summary.code.toUpperCase() === code.trim().toUpperCase()
    );
    if (!room) return;
    room.markedByUser[user.id] = [...markedNumbers];
    syncRoomPlayerSnapshot(room, user.id);
    saveMockDb(db);
  }
}

export const gameService: IGameService = USE_MOCK
  ? new MockGameService()
  : new RealGameService();
