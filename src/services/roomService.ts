import { generateUniqueTickets, getTicketSignature } from '../game/rules';
import type {
  CreateRoomRequest,
  JoinRoomRequest,
  LotoTicket,
  MarkMode,
  RoomDetail,
  RoomPlayer,
  RoomSummary,
  UpdatePlayerSetupRequest,
} from '../types';
import {
  clearActiveRoomSession,
  clearExplicitRoomLeave,
  readActiveRoomSessionForUser,
} from '../utils/activeRoomStorage';
import { USE_MOCK, ServiceError, apiRequest } from './apiClient';
import {
  MAX_PLAYER_BOTS_PER_ROOM,
  isBotModeEnabled,
  pickNextBotPlayerForRoom,
} from './botScript';
import { ensureAnonymousAuth, isFirebaseConfigured } from './firebase';
import {
  addBotPlayersFirestore,
  closeRoomFirestore,
  createRoomFirestore,
  getRoomFirestore,
  getRoomSummaryFirestore,
  joinRoomFirestore,
  kickPlayerFirestore,
  leaveRoomFirestore,
  listPublicRoomsFirestore,
  listRoomPlayersFirestore,
  startMatchFirestore,
  updatePlayerSetupFirestore,
} from './firebaseRoomStore';
import {
  buildRoomDetail,
  collectRoomTicketSignatures,
  createShuffledPool1To90,
  getActiveMockUser,
  getMockDb,
  saveMockDb,
  syncRoomPlayerSnapshot,
  type MockRoomRecord,
} from './mockDatabase';

export interface RoomSummaryMeta {
  room: RoomSummary;
  matchId: string | null;
}

export interface IRoomService {
  listPublicRooms(): Promise<RoomSummary[]>;
  getRoom(code: string): Promise<RoomDetail>;
  getRoomSummary(code: string): Promise<RoomSummaryMeta>;
  listRoomPlayers(code: string): Promise<RoomPlayer[]>;
  createRoom(req: CreateRoomRequest): Promise<RoomDetail>;
  joinRoom(code: string, req?: JoinRoomRequest): Promise<RoomDetail>;
  leaveRoom(code: string): Promise<void>;
  updateSetup(code: string, req: UpdatePlayerSetupRequest): Promise<RoomDetail>;
  updateMarkMode(code: string, markMode: MarkMode): Promise<void>;
  selectTicket(code: string, ticketId: string): Promise<RoomDetail>;
  refreshCandidateTickets(code: string): Promise<LotoTicket[]>;
  addBotPlayers(code: string, count?: number): Promise<RoomDetail>;
  kickPlayer(code: string, targetUserId: string): Promise<void>;
  closeRoom(code: string): Promise<void>;
  startMatch(code: string): Promise<void>;
}

class RealRoomService implements IRoomService {
  listPublicRooms(): Promise<RoomSummary[]> {
    return apiRequest<RoomSummary[]>('/api/rooms');
  }

  getRoom(code: string): Promise<RoomDetail> {
    return apiRequest<RoomDetail>(`/api/rooms/${encodeURIComponent(code)}`);
  }

  async getRoomSummary(code: string): Promise<RoomSummaryMeta> {
    const detail = await this.getRoom(code);
    return { room: detail.room, matchId: detail.gameState.matchId };
  }

  async listRoomPlayers(code: string): Promise<RoomPlayer[]> {
    const detail = await this.getRoom(code);
    return detail.players;
  }

  createRoom(req: CreateRoomRequest): Promise<RoomDetail> {
    return apiRequest<RoomDetail>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  joinRoom(code: string, req?: JoinRoomRequest): Promise<RoomDetail> {
    return apiRequest<RoomDetail>(`/api/rooms/${encodeURIComponent(code)}/join`, {
      method: 'POST',
      body: JSON.stringify(req ?? {}),
    });
  }

  leaveRoom(code: string): Promise<void> {
    return apiRequest<void>(`/api/rooms/${encodeURIComponent(code)}/leave`, {
      method: 'POST',
    });
  }

  updateSetup(code: string, req: UpdatePlayerSetupRequest): Promise<RoomDetail> {
    return apiRequest<RoomDetail>(`/api/rooms/${encodeURIComponent(code)}/setup`, {
      method: 'PUT',
      body: JSON.stringify(req),
    });
  }

  async updateMarkMode(code: string, markMode: MarkMode): Promise<void> {
    await this.updateSetup(code, { ticketCount: 1, markMode });
  }

  selectTicket(code: string, ticketId: string): Promise<RoomDetail> {
    return apiRequest<RoomDetail>(
      `/api/rooms/${encodeURIComponent(code)}/tickets/select`,
      {
        method: 'POST',
        body: JSON.stringify({ ticketId }),
      }
    );
  }

  refreshCandidateTickets(code: string): Promise<LotoTicket[]> {
    return apiRequest<LotoTicket[]>(
      `/api/rooms/${encodeURIComponent(code)}/tickets/candidates/refresh`,
      { method: 'POST' }
    );
  }

  addBotPlayers(code: string, count = 1): Promise<RoomDetail> {
    return apiRequest<RoomDetail>(
      `/api/rooms/${encodeURIComponent(code)}/bots`,
      {
        method: 'POST',
        body: JSON.stringify({ count }),
      }
    );
  }

  kickPlayer(code: string, targetUserId: string): Promise<void> {
    return apiRequest<void>(`/api/rooms/${encodeURIComponent(code)}/kick`, {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    });
  }

  closeRoom(code: string): Promise<void> {
    return apiRequest<void>(`/api/rooms/${encodeURIComponent(code)}/close`, {
      method: 'POST',
    });
  }

  startMatch(code: string): Promise<void> {
    return apiRequest<void>(`/api/rooms/${encodeURIComponent(code)}/start`, {
      method: 'POST',
    });
  }
}

function findRoomOrThrow(code: string): MockRoomRecord {
  const db = getMockDb();
  const normalized = code.trim().toUpperCase();
  const room = db.rooms.find((r) => r.summary.code.toUpperCase() === normalized);
  if (!room) {
    throw new ServiceError('Không tìm thấy phòng với mã này.', 'ROOM_NOT_FOUND', 404);
  }
  return room;
}

function isLocalBotHostedRoom(code: string): boolean {
  const db = getMockDb();
  const normalized = code.trim().toUpperCase();
  const room = db.rooms.find((r) => r.summary.code.toUpperCase() === normalized);
  return Boolean(room && room.summary.hostId.startsWith('bot_'));
}

class MockRoomService implements IRoomService {
  async listPublicRooms(): Promise<RoomSummary[]> {
    const db = getMockDb();
    const localRooms = db.rooms
      .filter((r) => r.summary.isPublic)
      .map((r) => ({ ...r.summary, playerCount: r.players.length }));

    if (!isFirebaseConfigured) {
      return localRooms;
    }

    try {
      const remoteRooms = await listPublicRoomsFirestore();
      const seen = new Set(remoteRooms.map((r) => r.code.toUpperCase()));
      const localBotOnly = localRooms.filter(
        (r) => r.hostId.startsWith('bot_') && !seen.has(r.code.toUpperCase())
      );
      return [...localBotOnly, ...remoteRooms];
    } catch {
      return localRooms;
    }
  }

  async getRoom(code: string): Promise<RoomDetail> {
    const db = getMockDb();
    const user = getActiveMockUser(db);

    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const remote = await getRoomFirestore(code, user?.id ?? null);
      if (remote) {
        return remote;
      }
    }

    const room = findRoomOrThrow(code);
    return buildRoomDetail(room, user?.id ?? null);
  }

  async getRoomSummary(code: string): Promise<RoomSummaryMeta> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const remote = await getRoomSummaryFirestore(code);
      if (remote) {
        return remote;
      }
    }
    const room = findRoomOrThrow(code);
    return {
      room: { ...room.summary, playerCount: room.players.length },
      matchId: room.matchId,
    };
  }

  async listRoomPlayers(code: string): Promise<RoomPlayer[]> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      return listRoomPlayersFirestore(code);
    }
    const room = findRoomOrThrow(code);
    return [...room.players].sort((a, b) => {
      if (a.isHost && !b.isHost) return -1;
      if (!a.isHost && b.isHost) return 1;
      return 0;
    });
  }

  async createRoom(req: CreateRoomRequest): Promise<RoomDetail> {
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) {
      throw new ServiceError('Vui lòng nhập tên hiển thị để tạo phòng.', 'UNAUTHORIZED', 401);
    }

    if (isFirebaseConfigured) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        const syncedUser = user.isGuest && user.id !== fbUser.uid
          ? { ...user, id: fbUser.uid }
          : user;
        if (syncedUser !== user) {
          db.guestUser = syncedUser;
          saveMockDb(db);
        }
        return createRoomFirestore(req, syncedUser);
      }
    }

    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars[Math.floor(Math.random() * chars.length)]!;
    }

    const hostPlayer = {
      userId: user.id,
      displayName: user.displayName,
      avatarId: user.avatarId,
      isHost: true,
      isReady: true,
      isEliminated: false,
      ticketCount: 0,
      markMode: 'auto' as const,
      virtualCoins: user.virtualCoins,
    };

    const players = [hostPlayer];

    const clampedMaxPlayers = Math.min(200, Math.max(2, Math.round(req.maxPlayers)));
    const maxAllowedWinners = Math.max(1, Math.min(200, clampedMaxPlayers - 1));
    const clampedMaxWinners = Math.min(
      maxAllowedWinners,
      Math.max(1, Math.round(req.maxWinners ?? 1))
    );

    const newRoom: MockRoomRecord = {
      summary: {
        code,
        name: req.name.trim(),
        hostId: user.id,
        hostName: user.displayName,
        isPublic: req.isPublic,
        hasPassword: Boolean(req.password?.trim()),
        maxPlayers: clampedMaxPlayers,
        maxWinners: clampedMaxWinners,
        playerCount: players.length,
        status: 'waiting',
        callSpeed: req.callSpeed,
        callMode: req.callMode,
        createdAt: new Date().toISOString(),
      },
      password: req.password?.trim() || undefined,
      kickOnFalseKinh: req.kickOnFalseKinh,
      players,
      ticketsByUser: {},
      candidateTicketsByUser: {},
      markedByUser: {},
      calledNumbers: [],
      remainingNumbers: [],
      matchId: null,
      startedAt: null,
      eliminatedUserIds: [],
      roundSummary: null,
      playerSnapshots: {},
    };

    // Chủ phòng chỉ điều phối & gọi số, không chọn tờ Lô Tô; Bot chỉ thêm khi Host chủ động thêm trong Chế độ Bot
    newRoom.candidateTicketsByUser[user.id] = [];
    newRoom.ticketsByUser[user.id] = [];
    syncRoomPlayerSnapshot(newRoom, user.id);

    db.rooms.unshift(newRoom);
    saveMockDb(db);
    return buildRoomDetail(newRoom, user.id);
  }

  async joinRoom(code: string, req?: JoinRoomRequest): Promise<RoomDetail> {
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) {
      throw new ServiceError('Vui lòng nhập tên hiển thị trước khi vào phòng.', 'UNAUTHORIZED', 401);
    }

    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        const syncedUser = user.isGuest && user.id !== fbUser.uid
          ? { ...user, id: fbUser.uid }
          : user;
        if (syncedUser !== user) {
          db.guestUser = syncedUser;
          saveMockDb(db);
        }
        const remote = await joinRoomFirestore(code, syncedUser, req?.password);
        if (remote) {
          return remote;
        }
      }
    }

    const room = findRoomOrThrow(code);

    const hostSnapshot = room.playerSnapshots?.[user.id];
    const savedSession = readActiveRoomSessionForUser(user.id);
    const matchingSaved =
      savedSession &&
      savedSession.roomCode === room.summary.code &&
      (room.summary.status === 'waiting' ||
        (room.summary.status === 'playing' &&
          (!savedSession.matchId ||
            !room.matchId ||
            savedSession.matchId === room.matchId)))
        ? savedSession
        : null;

    const snapshotToRestore = hostSnapshot
      ? {
          selectedTicket: hostSnapshot.selectedTicket ?? matchingSaved?.selectedTicket ?? null,
          candidateTickets:
            hostSnapshot.candidateTickets.length > 0
              ? hostSnapshot.candidateTickets
              : matchingSaved?.candidateTickets ?? [],
          markMode: hostSnapshot.markMode ?? matchingSaved?.markMode ?? 'auto',
          markedNumbers:
            hostSnapshot.markedNumbers.length > 0
              ? hostSnapshot.markedNumbers
              : matchingSaved?.markedNumbers ?? [],
          isEliminated: hostSnapshot.isEliminated,
        }
      : matchingSaved
      ? {
          selectedTicket: matchingSaved.selectedTicket,
          candidateTickets: matchingSaved.candidateTickets,
          markMode: matchingSaved.markMode,
          markedNumbers: matchingSaved.markedNumbers,
          isEliminated: false,
        }
      : null;

    const usedByOthers = new Set<string>();
    for (const [uid, tickets] of Object.entries(room.ticketsByUser)) {
      if (uid === user.id) continue;
      for (const t of tickets) usedByOthers.add(getTicketSignature(t));
    }
    for (const [uid, candidates] of Object.entries(room.candidateTicketsByUser)) {
      if (uid === user.id) continue;
      for (const t of candidates) usedByOthers.add(getTicketSignature(t));
    }
    if (room.summary.status !== 'finished' && room.playerSnapshots) {
      for (const [uid, snap] of Object.entries(room.playerSnapshots)) {
        if (uid === user.id || !snap.selectedTicket) continue;
        usedByOthers.add(getTicketSignature(snap.selectedTicket));
      }
    }

    const isHost = room.summary.hostId === user.id;
    const summaryMatchesCurrent =
      room.roundSummary &&
      (room.summary.status === 'finished' ||
        !room.matchId ||
        !room.roundSummary.matchId ||
        room.roundSummary.matchId === room.matchId);
    const existingWinnerEntry =
      !isHost && summaryMatchesCurrent
        ? room.roundSummary?.winners.find((w) => w.userId === user.id) ?? null
        : null;
    const savedWinningTickets =
      existingWinnerEntry && room.roundSummary
        ? room.roundSummary.winningTicketsByUser[user.id] ?? []
        : [];
    const winningTicketToRestore = existingWinnerEntry
      ? savedWinningTickets.find((t) => t.id === existingWinnerEntry.ticketId) ??
        savedWinningTickets[0] ??
        null
      : null;

    const existing = room.players.find((p) => p.userId === user.id);
    if (!existing) {
      if (room.summary.status !== 'waiting') {
        throw new ServiceError(
          room.summary.status === 'finished'
            ? 'Ván đấu đã kết thúc, không thể tham gia mới.'
            : 'Phòng đã bắt đầu ván đấu, không thể tham gia mới.',
          'ROOM_LOCKED',
          403
        );
      }
      if (
        room.summary.hasPassword &&
        room.password &&
        room.password !== req?.password &&
        !existingWinnerEntry
      ) {
        throw new ServiceError('Mật khẩu phòng không đúng.', 'INVALID_ROOM_PASSWORD', 403);
      }
      if (room.players.length >= room.summary.maxPlayers && !existingWinnerEntry) {
        throw new ServiceError('Phòng đã đầy người chơi.', 'ROOM_FULL', 409);
      }
      room.players.push({
        userId: user.id,
        displayName: user.displayName,
        avatarId: user.avatarId,
        isHost,
        isReady: true,
        isEliminated: isHost
          ? false
          : room.eliminatedUserIds.includes(user.id) ||
            Boolean(snapshotToRestore?.isEliminated),
        ticketCount: isHost ? 0 : 1,
        markMode: snapshotToRestore ? snapshotToRestore.markMode : 'auto',
        virtualCoins: user.virtualCoins,
      });

      if (isHost) {
        room.ticketsByUser[user.id] = [];
        room.candidateTicketsByUser[user.id] = [];
        room.markedByUser[user.id] = [];
      } else if (winningTicketToRestore) {
        room.ticketsByUser[user.id] = [winningTicketToRestore];
        room.candidateTicketsByUser[user.id] = [];
        const calledSet = new Set(room.calledNumbers);
        room.markedByUser[user.id] = snapshotToRestore
          ? snapshotToRestore.markedNumbers.filter((n) => calledSet.has(n))
          : [];
      } else if (snapshotToRestore) {
        const validSavedTicket =
          snapshotToRestore.selectedTicket &&
          !usedByOthers.has(getTicketSignature(snapshotToRestore.selectedTicket))
            ? snapshotToRestore.selectedTicket
            : null;
        if (validSavedTicket) {
          room.ticketsByUser[user.id] = [validSavedTicket];
        } else {
          const used = collectRoomTicketSignatures(room, user.id, user.id);
          room.ticketsByUser[user.id] = generateUniqueTickets(1, used);
        }
        room.candidateTicketsByUser[user.id] = [];

        room.markedByUser[user.id] = [];
      } else {
        const used = collectRoomTicketSignatures(room, user.id, user.id);
        room.ticketsByUser[user.id] = generateUniqueTickets(1, used);
        room.candidateTicketsByUser[user.id] = [];
        room.markedByUser[user.id] = [];
      }

      syncRoomPlayerSnapshot(room, user.id);
      room.summary.playerCount = room.players.length;
      saveMockDb(db);
    } else {
      let dirty = false;
      if (!existing.isReady) {
        existing.isReady = true;
        dirty = true;
      }
      if (existing.isHost) {
        if (
          (room.ticketsByUser[user.id]?.length ?? 0) > 0 ||
          (room.candidateTicketsByUser[user.id]?.length ?? 0) > 0 ||
          existing.ticketCount !== 0
        ) {
          room.ticketsByUser[user.id] = [];
          room.candidateTicketsByUser[user.id] = [];
          room.markedByUser[user.id] = [];
          existing.ticketCount = 0;
          dirty = true;
        }
      } else {
        if ((room.candidateTicketsByUser[user.id]?.length ?? 0) > 0) {
          room.candidateTicketsByUser[user.id] = [];
          dirty = true;
        }
        if (
          winningTicketToRestore &&
          (room.ticketsByUser[user.id]?.[0]?.id !== winningTicketToRestore.id)
        ) {
          room.ticketsByUser[user.id] = [winningTicketToRestore];
          existing.ticketCount = 1;
          dirty = true;
        } else if ((room.ticketsByUser[user.id] ?? []).length === 0) {
          if (
            snapshotToRestore?.selectedTicket &&
            !usedByOthers.has(getTicketSignature(snapshotToRestore.selectedTicket))
          ) {
            room.ticketsByUser[user.id] = [snapshotToRestore.selectedTicket];
          } else {
            const used = collectRoomTicketSignatures(room, user.id, user.id);
            room.ticketsByUser[user.id] = generateUniqueTickets(1, used);
          }
          existing.ticketCount = 1;
          dirty = true;
        }
        if (
          room.summary.status === 'playing' &&
          (room.markedByUser[user.id] ?? []).length === 0 &&
          snapshotToRestore &&
          snapshotToRestore.markedNumbers.length > 0
        ) {
          const calledSet = new Set(room.calledNumbers);
          room.markedByUser[user.id] = snapshotToRestore.markedNumbers.filter((n) =>
            calledSet.has(n)
          );
          dirty = true;
        }
      }
      if (dirty) {
        syncRoomPlayerSnapshot(room, user.id);
        saveMockDb(db);
      }
    }

    return buildRoomDetail(room, user.id);
  }

  async leaveRoom(code: string): Promise<void> {
    const normalized = code.trim().toUpperCase();
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        await leaveRoomFirestore(code);
        const saved = readActiveRoomSessionForUser(fbUser.uid);
        if (saved && saved.roomCode === normalized) {
          clearActiveRoomSession();
        }
        return;
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) return;
    const saved = readActiveRoomSessionForUser(user.id);
    if (saved && saved.roomCode === normalized) {
      clearActiveRoomSession();
    }
    const room = db.rooms.find((r) => r.summary.code.toUpperCase() === normalized);
    if (!room) return;

    const isMember = room.players.some((p) => p.userId === user.id);
    if (!isMember) return;

    // Lưu lại trạng thái mới nhất vào cụm phòng của Host trước khi người chơi tạm rời phòng
    syncRoomPlayerSnapshot(room, user.id);

    // Khi ván đã bắt đầu hoặc đã kết thúc, giữ nguyên tài liệu player để người chơi bị thoát có thể vào lại đúng vé & kết quả
    if (room.summary.status !== 'waiting') {
      saveMockDb(db);
      return;
    }

    room.players = room.players.filter((p) => p.userId !== user.id);
    delete room.ticketsByUser[user.id];
    delete room.candidateTicketsByUser[user.id];
    delete room.markedByUser[user.id];

    if (room.summary.hostId === user.id && room.players.length > 0) {
      const nextHuman = room.players.find((p) => !p.isBot);
      if (nextHuman) {
        nextHuman.isHost = true;
        nextHuman.isReady = true;
        nextHuman.ticketCount = 0;
        room.summary.hostId = nextHuman.userId;
        room.summary.hostName = nextHuman.displayName;
        room.ticketsByUser[nextHuman.userId] = [];
        room.candidateTicketsByUser[nextHuman.userId] = [];
        room.markedByUser[nextHuman.userId] = [];
        syncRoomPlayerSnapshot(room, nextHuman.userId);
      }
    }

    room.summary.playerCount = room.players.length;
    saveMockDb(db);
  }

  async updateSetup(code: string, req: UpdatePlayerSetupRequest): Promise<RoomDetail> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        await updatePlayerSetupFirestore(code, req.markMode);
        const refreshed = await getRoomFirestore(code, fbUser.uid);
        if (refreshed) return refreshed;
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    const room = findRoomOrThrow(code);

    const player = room.players.find((p) => p.userId === user.id);
    if (!player) throw new ServiceError('Bạn chưa ở trong phòng này.', 'NOT_IN_ROOM', 403);

    player.markMode = req.markMode;
    syncRoomPlayerSnapshot(room, user.id);
    saveMockDb(db);
    return buildRoomDetail(room, user.id);
  }

  async updateMarkMode(code: string, markMode: MarkMode): Promise<void> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        await updatePlayerSetupFirestore(code, markMode);
        return;
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    const room = findRoomOrThrow(code);
    const player = room.players.find((p) => p.userId === user.id);
    if (!player) throw new ServiceError('Bạn chưa ở trong phòng này.', 'NOT_IN_ROOM', 403);
    player.markMode = markMode;
    syncRoomPlayerSnapshot(room, user.id);
    saveMockDb(db);
  }

  async selectTicket(code: string, _ticketId: string): Promise<RoomDetail> {
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    findRoomOrThrow(code);
    throw new ServiceError(
      'Hệ thống tự động cấp tờ Lô Tô khi tham gia phòng, không cần chọn thủ công.',
      'TICKET_AUTO_ASSIGNED',
      400
    );
  }

  async refreshCandidateTickets(code: string): Promise<LotoTicket[]> {
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    findRoomOrThrow(code);
    throw new ServiceError(
      'Hệ thống tự động cấp tờ Lô Tô khi tham gia phòng, không thể đổi bộ tờ mẫu.',
      'TICKET_AUTO_ASSIGNED',
      400
    );
  }

  async addBotPlayers(code: string, count = 1): Promise<RoomDetail> {
    if (!isBotModeEnabled()) {
      throw new ServiceError(
        'Chế độ Bot đang tắt. Vui lòng bật Chế độ Bot trong menu trước.',
        'BOT_MODE_DISABLED',
        400
      );
    }
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        const remote = await addBotPlayersFirestore(code, count);
        if (remote) return remote;
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    const room = findRoomOrThrow(code);

    if (room.summary.hostId !== user.id) {
      throw new ServiceError('Chỉ chủ phòng mới có thể thêm Bot vào phòng.', 'FORBIDDEN', 403);
    }
    if (room.summary.status !== 'waiting') {
      throw new ServiceError(
        'Chỉ có thể thêm Bot khi phòng đang ở trạng thái chờ.',
        'MATCH_IN_PROGRESS',
        400
      );
    }

    const currentBotCount = room.players.filter((p) => p.isBot && !p.isHost).length;
    if (currentBotCount >= MAX_PLAYER_BOTS_PER_ROOM) {
      throw new ServiceError(
        `Mỗi phòng chỉ được thêm tối đa ${MAX_PLAYER_BOTS_PER_ROOM} Bot chơi Lô Tô.`,
        'MAX_BOTS_REACHED',
        400
      );
    }

    const availableSlots = room.summary.maxPlayers - room.players.length;
    if (availableSlots <= 0) {
      throw new ServiceError('Phòng đã đầy người chơi.', 'ROOM_FULL', 409);
    }

    const requestedCount = Math.max(1, Math.floor(count));
    const toAdd = Math.min(
      requestedCount,
      MAX_PLAYER_BOTS_PER_ROOM - currentBotCount,
      availableSlots
    );

    for (let i = 0; i < toAdd; i++) {
      const botPlayer = pickNextBotPlayerForRoom(room);
      const used = collectRoomTicketSignatures(room);
      room.players.push(botPlayer);
      room.ticketsByUser[botPlayer.userId] = generateUniqueTickets(1, used);
      room.candidateTicketsByUser[botPlayer.userId] = [];
      room.markedByUser[botPlayer.userId] = [];
      syncRoomPlayerSnapshot(room, botPlayer.userId);
    }

    room.summary.playerCount = room.players.length;
    saveMockDb(db);
    return buildRoomDetail(room, user.id);
  }

  async kickPlayer(code: string, targetUserId: string): Promise<void> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        await kickPlayerFirestore(code, targetUserId);
        return;
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    const room = findRoomOrThrow(code);
    if (room.summary.hostId !== user.id) {
      throw new ServiceError('Chỉ chủ phòng mới có quyền mời người chơi ra.', 'FORBIDDEN', 403);
    }
    const target = room.players.find((p) => p.userId === targetUserId);
    if (!target || target.userId === user.id) return;
    room.players = room.players.filter((p) => p.userId !== targetUserId);
    delete room.ticketsByUser[targetUserId];
    delete room.candidateTicketsByUser[targetUserId];
    if (room.playerSnapshots) {
      delete room.playerSnapshots[targetUserId];
    }
    room.summary.playerCount = room.players.length;
    saveMockDb(db);
  }

  async closeRoom(code: string): Promise<void> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        await closeRoomFirestore(code);
        clearActiveRoomSession();
        clearExplicitRoomLeave();
        return;
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    const room = findRoomOrThrow(code);
    if (room.summary.hostId !== user.id) {
      throw new ServiceError('Chỉ chủ phòng mới có quyền kết thúc phòng chơi.', 'FORBIDDEN', 403);
    }
    db.rooms = db.rooms.filter((r) => r.summary.code !== room.summary.code);
    saveMockDb(db);
    clearActiveRoomSession();
    clearExplicitRoomLeave();
  }

  async startMatch(code: string): Promise<void> {
    if (isFirebaseConfigured && !isLocalBotHostedRoom(code)) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser) {
        await startMatchFirestore(code);
        return;
      }
    }
    const db = getMockDb();
    const user = getActiveMockUser(db);
    if (!user) throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
    const room = findRoomOrThrow(code);

    const isHostOrBotHost =
      room.summary.hostId === user.id || room.summary.hostId.startsWith('bot_');
    if (!isHostOrBotHost) {
      throw new ServiceError('Chỉ chủ phòng mới có thể bắt đầu ván.', 'FORBIDDEN', 403);
    }

    room.summary.status = 'playing';
    room.matchId = `match_${Date.now()}`;
    room.startedAt = new Date().toISOString();
    room.calledNumbers = [];
    room.remainingNumbers = createShuffledPool1To90();
    room.eliminatedUserIds = [];
    room.roundSummary = null;

    for (const p of room.players) {
      p.isEliminated = false;
      room.markedByUser[p.userId] = [];
      if (p.isHost) {
        p.ticketCount = 0;
        room.ticketsByUser[p.userId] = [];
        room.candidateTicketsByUser[p.userId] = [];
        syncRoomPlayerSnapshot(room, p.userId);
        continue;
      }
      const existing = room.ticketsByUser[p.userId] ?? [];
      if (existing.length === 0) {
        const used = collectRoomTicketSignatures(room);
        room.ticketsByUser[p.userId] = generateUniqueTickets(1, used);
      }
      room.candidateTicketsByUser[p.userId] = [];
      p.ticketCount = room.ticketsByUser[p.userId]?.length ?? 1;
      syncRoomPlayerSnapshot(room, p.userId);
    }

    saveMockDb(db);
  }
}

export const roomService: IRoomService = USE_MOCK
  ? new MockRoomService()
  : new RealRoomService();
