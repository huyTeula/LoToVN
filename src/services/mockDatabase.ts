import {
  TICKET_CONFIG,
  checkRowWin,
  generateUniqueTickets,
  getTicketSignature,
} from '../game/rules';
import {
  ensureTwoBotHostedRooms,
  isBotModeEnabled,
  notifyBotModeChanged,
  stripBotsWhenDisabled,
  syncBotMarkedNumbers,
  writeBotModeFlag,
} from './botScript';
import type {
  AdminDashboardStats,
  AdminMatchRecord,
  LotoTicket,
  MarkMode,
  MatchHistoryItem,
  PlayerReport,
  RoomDetail,
  RoomPlayer,
  RoomSummary,
  RoundSummary,
  RoundWinner,
  User,
} from '../types';

export interface SavedRoomPlayerSnapshot {
  selectedTicket: LotoTicket | null;
  candidateTickets: LotoTicket[];
  markMode: MarkMode;
  markedNumbers: number[];
  isEliminated: boolean;
}

export interface MockUserRecord extends User {
  password?: string;
  gamesPlayed: number;
  gamesWon: number;
  weeklyWins: number;
  monthlyWins: number;
  dailyWins: number;
}

export interface MockRoomRecord {
  summary: RoomSummary;
  password?: string;
  kickOnFalseKinh: boolean;
  players: RoomPlayer[];
  ticketsByUser: Record<string, LotoTicket[]>;
  candidateTicketsByUser: Record<string, LotoTicket[]>;
  markedByUser: Record<string, number[]>;
  calledNumbers: number[];
  remainingNumbers: number[];
  matchId: string | null;
  startedAt: string | null;
  eliminatedUserIds: string[];
  roundSummary: RoundSummary | null;
  playerSnapshots?: Record<string, SavedRoomPlayerSnapshot>;
}

export interface MockDbState {
  currentUserId: string | null;
  guestUser: User | null;
  users: MockUserRecord[];
  rooms: MockRoomRecord[];
  matches: AdminMatchRecord[];
  userHistory: Record<string, MatchHistoryItem[]>;
  reports: PlayerReport[];
}

const STORAGE_KEY = 'loto_pho_hoi_mock_db_v4';

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function isoMinutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

/**
 * Thu thập toàn bộ chữ ký tờ Lô Tô đang được giữ hoặc hiển thị cho các người chơi trong phòng
 * để đảm bảo không có bất kỳ 2 tờ nào trùng nhau.
 */
export function collectRoomTicketSignatures(
  room: MockRoomRecord,
  excludeCandidateUserId?: string,
  excludeSnapshotUserId?: string
): Set<string> {
  const used = new Set<string>();

  for (const tickets of Object.values(room.ticketsByUser)) {
    for (const t of tickets) {
      used.add(getTicketSignature(t));
    }
  }

  for (const [uid, candidates] of Object.entries(room.candidateTicketsByUser)) {
    if (excludeCandidateUserId && uid === excludeCandidateUserId) continue;
    for (const t of candidates) {
      used.add(getTicketSignature(t));
    }
  }

  if (room.summary.status !== 'finished' && room.playerSnapshots) {
    for (const [uid, snapshot] of Object.entries(room.playerSnapshots)) {
      if (excludeSnapshotUserId && uid === excludeSnapshotUserId) continue;
      if (snapshot.selectedTicket) {
        used.add(getTicketSignature(snapshot.selectedTicket));
      }
    }
  }

  return used;
}

/**
 * Sinh 4 tờ Lô Tô ứng viên hoàn toàn khác biệt cho một người chơi trong phòng.
 */
export function assignUniqueCandidatesForPlayer(
  room: MockRoomRecord,
  userId: string,
  excludeCurrentCandidates = true
): LotoTicket[] {
  const excluded = collectRoomTicketSignatures(
    room,
    excludeCurrentCandidates ? undefined : userId,
    userId
  );
  const candidates = generateUniqueTickets(
    TICKET_CONFIG.CANDIDATE_CHOICES_COUNT,
    excluded
  );
  room.candidateTicketsByUser[userId] = candidates;
  return candidates;
}

/**
 * Ghi trạng thái chơi của 1 player vào cụm dữ liệu phòng của Host.
 */
export function syncRoomPlayerSnapshot(
  room: MockRoomRecord,
  userId: string
): void {
  room.playerSnapshots = room.playerSnapshots ?? {};
  const player = room.players.find((p) => p.userId === userId);
  const prevSnapshot = room.playerSnapshots[userId];

  // Nếu người chơi đã rời khỏi danh sách hoạt động, không ghi đè mất tờ Lô Tô đã lưu trước đó
  if (!player && prevSnapshot) {
    return;
  }

  const selected = player?.isHost ? null : (room.ticketsByUser[userId] ?? [])[0] ?? null;
  const candidates = player?.isHost ? [] : room.candidateTicketsByUser[userId] ?? [];
  const marked = player?.isHost ? [] : room.markedByUser[userId] ?? [];

  room.playerSnapshots[userId] = {
    selectedTicket: selected,
    candidateTickets: candidates,
    markMode: player?.markMode ?? prevSnapshot?.markMode ?? 'auto',
    markedNumbers: [...marked],
    isEliminated: room.eliminatedUserIds.includes(userId) || Boolean(player?.isEliminated),
  };
}

function createInitialMockDb(): MockDbState {
  const users: MockUserRecord[] = [
    {
      id: 'usr_admin',
      email: 'admin@lotophohoi.vn',
      password: '123456',
      displayName: 'Bác Ba Phố Hội',
      avatarId: 'lion',
      role: 'Admin',
      status: 'Active',
      virtualCoins: 1850,
      joinedAt: isoDaysAgo(120),
      lastDailyClaimAt: null,
      gamesPlayed: 64,
      gamesWon: 23,
      dailyWins: 2,
      weeklyWins: 7,
      monthlyWins: 16,
    },
    {
      id: 'usr_linh',
      email: 'linh@lotophohoi.vn',
      password: '123456',
      displayName: 'Mỹ Linh',
      avatarId: 'apricot',
      role: 'Player',
      status: 'Active',
      virtualCoins: 1240,
      joinedAt: isoDaysAgo(45),
      lastDailyClaimAt: null,
      gamesPlayed: 42,
      gamesWon: 14,
      dailyWins: 3,
      weeklyWins: 8,
      monthlyWins: 14,
    },
    {
      id: 'usr_minh',
      email: 'minh@lotophohoi.vn',
      password: '123456',
      displayName: 'Tuấn Minh',
      avatarId: 'lantern',
      role: 'Player',
      status: 'Active',
      virtualCoins: 980,
      joinedAt: isoDaysAgo(30),
      lastDailyClaimAt: isoDaysAgo(2),
      gamesPlayed: 35,
      gamesWon: 11,
      dailyWins: 1,
      weeklyWins: 5,
      monthlyWins: 11,
    },
    {
      id: 'usr_lan',
      email: 'lan@lotophohoi.vn',
      password: '123456',
      displayName: 'Cô Tư Bánh Tét',
      avatarId: 'jade',
      role: 'Player',
      status: 'Active',
      virtualCoins: 1560,
      joinedAt: isoDaysAgo(80),
      lastDailyClaimAt: null,
      gamesPlayed: 58,
      gamesWon: 19,
      dailyWins: 2,
      weeklyWins: 6,
      monthlyWins: 13,
    },
    {
      id: 'usr_nam',
      email: 'nam@lotophohoi.vn',
      password: '123456',
      displayName: 'Hoàng Nam',
      avatarId: 'drum',
      role: 'Player',
      status: 'Active',
      virtualCoins: 720,
      joinedAt: isoDaysAgo(14),
      lastDailyClaimAt: null,
      gamesPlayed: 18,
      gamesWon: 5,
      dailyWins: 1,
      weeklyWins: 4,
      monthlyWins: 5,
    },
    {
      id: 'usr_locked',
      email: 'spam@lotophohoi.vn',
      password: '123456',
      displayName: 'Nick Quấy Rối',
      avatarId: 'carp',
      role: 'Player',
      status: 'Locked',
      virtualCoins: 100,
      joinedAt: isoDaysAgo(10),
      lastDailyClaimAt: null,
      gamesPlayed: 4,
      gamesWon: 0,
      dailyWins: 0,
      weeklyWins: 0,
      monthlyWins: 0,
    },
  ];

  const rooms: MockRoomRecord[] = [];

  const matches: AdminMatchRecord[] = [
    {
      matchId: 'match_101',
      roomCode: 'HOI88',
      roomName: 'Đêm Hội Hoa Đăng',
      startedAt: isoMinutesAgo(150),
      endedAt: isoMinutesAgo(139),
      playerNames: ['Mỹ Linh', 'Cô Tư Bánh Tét', 'Tuấn Minh', 'Cô Sáu Chợ Lớn'],
      winnerNames: ['Mỹ Linh'],
      calledNumbers: [12, 45, 7, 81, 33, 24, 68, 19, 52, 90, 4, 71, 38, 15, 62, 29, 84, 56],
    },
    {
      matchId: 'match_102',
      roomCode: 'TET26',
      roomName: 'Xóm Chợ Quê',
      startedAt: isoMinutesAgo(95),
      endedAt: isoMinutesAgo(83),
      playerNames: ['Bác Ba Phố Hội', 'Hoàng Nam', 'Anh Hai Lúa'],
      winnerNames: ['Bác Ba Phố Hội'],
      calledNumbers: [3, 18, 42, 65, 77, 11, 28, 50, 89, 21, 37, 60, 14, 73, 8, 49, 82, 5, 31],
    },
  ];

  const userHistory: Record<string, MatchHistoryItem[]> = {
    usr_linh: [
      {
        matchId: 'match_101',
        roomCode: 'HOI88',
        roomName: 'Đêm Hội Hoa Đăng',
        playedAt: isoMinutesAgo(139),
        playerCount: 4,
        ticketsUsed: 1,
        calledCount: 18,
        isWinner: true,
        coinsEarned: 120,
      },
      {
        matchId: 'match_098',
        roomCode: 'XUAN9',
        roomName: 'Phòng Hoa Mai',
        playedAt: isoDaysAgo(1),
        playerCount: 6,
        ticketsUsed: 1,
        calledCount: 27,
        isWinner: false,
        coinsEarned: 20,
      },
    ],
    usr_admin: [
      {
        matchId: 'match_102',
        roomCode: 'TET26',
        roomName: 'Xóm Chợ Quê',
        playedAt: isoMinutesAgo(83),
        playerCount: 3,
        ticketsUsed: 1,
        calledCount: 19,
        isWinner: true,
        coinsEarned: 120,
      },
    ],
  };

  const reports: PlayerReport[] = [
    {
      id: 'rep_01',
      reporterId: 'usr_linh',
      reporterName: 'Mỹ Linh',
      targetUserId: 'usr_locked',
      targetUserName: 'Nick Quấy Rối',
      targetUserStatus: 'Locked',
      roomCode: 'HOI88',
      reason: 'offensive_chat',
      note: 'Hành vi gây rối trong phòng công khai.',
      status: 'Resolved',
      createdAt: isoDaysAgo(2),
      resolvedAt: isoDaysAgo(1),
    },
    {
      id: 'rep_02',
      reporterId: 'usr_minh',
      reporterName: 'Tuấn Minh',
      targetUserId: 'usr_nam',
      targetUserName: 'Hoàng Nam',
      targetUserStatus: 'Active',
      roomCode: 'TET26',
      reason: 'cheating',
      note: 'Báo KINH sai nhiều lần liên tiếp.',
      status: 'Pending',
      createdAt: isoMinutesAgo(40),
      resolvedAt: null,
    },
  ];

  return {
    currentUserId: null,
    guestUser: null,
    users,
    rooms,
    matches,
    userHistory,
    reports,
  };
}

let memoryDb: MockDbState | null = null;

export function resetMockDbCache(): void {
  memoryDb = null;
}

export function getMockDb(): MockDbState {
  if (memoryDb) {
    if (!isBotModeEnabled() && stripBotsWhenDisabled(memoryDb)) {
      saveMockDb(memoryDb);
    }
    return memoryDb;
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as MockDbState;
        if (parsed && Array.isArray(parsed.rooms)) {
          for (const room of parsed.rooms) {
            room.ticketsByUser = room.ticketsByUser ?? {};
            room.candidateTicketsByUser = room.candidateTicketsByUser ?? {};
            room.markedByUser = room.markedByUser ?? {};
            room.calledNumbers = room.calledNumbers ?? [];
            room.remainingNumbers = room.remainingNumbers ?? [];
            room.eliminatedUserIds = room.eliminatedUserIds ?? [];
            room.playerSnapshots = room.playerSnapshots ?? {};
            for (const p of room.players ?? []) {
              p.isReady = true;
            }
          }
          let sanitized = false;
          if (!isBotModeEnabled()) {
            sanitized = stripBotsWhenDisabled(parsed);
          }
          memoryDb = parsed;
          if (sanitized) {
            saveMockDb(memoryDb);
          }
          return memoryDb;
        }
      }
    } catch {
      // Bỏ qua lỗi đọc storage
    }
  }

  const initialDb = createInitialMockDb();
  if (isBotModeEnabled()) {
    ensureTwoBotHostedRooms(
      initialDb,
      collectRoomTicketSignatures,
      syncRoomPlayerSnapshot
    );
  }
  memoryDb = initialDb;
  saveMockDb(memoryDb);
  return memoryDb;
}

/**
 * Kích hoạt Chế độ Bot: bật cờ lưu trữ và tự động tạo 2 phòng chơi trống
 * (mỗi phòng gồm 1 Bot làm Chủ phòng và 3 Bot khác làm người chơi).
 */
export function activateBotModeScript(): MockDbState {
  writeBotModeFlag(true);
  const db = getMockDb();
  ensureTwoBotHostedRooms(db, collectRoomTicketSignatures, syncRoomPlayerSnapshot);
  saveMockDb(db);
  notifyBotModeChanged(true);
  return db;
}

/**
 * Tắt Chế độ Bot: xóa toàn bộ phòng Bot và các Bot đang tham gia trong phòng khác.
 */
export function deactivateBotModeScript(): MockDbState {
  writeBotModeFlag(false);
  const db = getMockDb();
  stripBotsWhenDisabled(db);
  saveMockDb(db);
  notifyBotModeChanged(false);
  return db;
}

export function setBotModeScriptEnabled(enabled: boolean): MockDbState {
  return enabled ? activateBotModeScript() : deactivateBotModeScript();
}

export function saveMockDb(db: MockDbState): void {
  memoryDb = db;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch {
      // Bỏ qua lỗi quota
    }
  }
}

export function toPublicUser(record: MockUserRecord): User {
  return {
    id: record.id,
    email: record.email,
    displayName: record.displayName,
    avatarId: record.avatarId,
    role: record.role,
    status: record.status,
    virtualCoins: record.virtualCoins,
    joinedAt: record.joinedAt,
    lastDailyClaimAt: record.lastDailyClaimAt ?? null,
    isGuest: record.isGuest,
  };
}

export function getActiveMockUser(db: MockDbState): User | null {
  if (db.guestUser) return db.guestUser;
  if (!db.currentUserId) return null;
  const found = db.users.find((u) => u.id === db.currentUserId);
  if (!found || found.status === 'Locked') return null;
  return toPublicUser(found);
}

/**
 * Xây dựng dữ liệu chi tiết phòng, luôn đảm bảo Host đứng ở vị trí số 1 trong danh sách người chơi.
 */
export function buildRoomDetail(room: MockRoomRecord, viewerId: string | null): RoomDetail {
  const tickets = viewerId ? room.ticketsByUser[viewerId] ?? [] : [];
  const candidates = viewerId ? room.candidateTicketsByUser[viewerId] ?? [] : [];
  const marked = viewerId ? room.markedByUser[viewerId] ?? [] : [];

  const sortedPlayers = [...room.players]
    .map((p) => ({ ...p }))
    .sort((a, b) => {
      if (a.isHost && !b.isHost) return -1;
      if (!a.isHost && b.isHost) return 1;
      return 0;
    });

  return {
    room: {
      ...room.summary,
      playerCount: room.players.length,
    },
    kickOnFalseKinh: room.kickOnFalseKinh,
    players: sortedPlayers,
    gameState: {
      roomCode: room.summary.code,
      status: room.summary.status,
      matchId: room.matchId,
      calledNumbers: [...room.calledNumbers],
      lastCalledNumber:
        room.calledNumbers.length > 0
          ? room.calledNumbers[room.calledNumbers.length - 1] ?? null
          : null,
      startedAt: room.startedAt,
      myTickets: tickets,
      candidateTickets: candidates,
      myMarkedNumbers: marked,
      eliminatedUserIds: [...room.eliminatedUserIds],
      roundSummary: room.roundSummary,
    },
  };
}

export function createShuffledPool1To90(): number[] {
  const nums = Array.from({ length: 90 }, (_, i) => i + 1);
  for (let i = nums.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = nums[i]!;
    nums[i] = nums[j]!;
    nums[j] = tmp;
  }
  return nums;
}

export function recordMockWinners(
  db: MockDbState,
  room: MockRoomRecord,
  newWinners: RoundWinner[]
): RoundSummary {
  const nowIso = new Date().toISOString();
  const existingSummary = room.roundSummary;
  const validExisting =
    existingSummary &&
    (!room.matchId || !existingSummary.matchId || existingSummary.matchId === room.matchId)
      ? existingSummary
      : null;
  const baseWinners = validExisting ? validExisting.winners : [];
  const baseTickets = validExisting ? { ...validExisting.winningTicketsByUser } : {};
  const existingIds = new Set(baseWinners.map((w) => w.userId));
  const mergedWinners = [...baseWinners];
  const newlyAdded: RoundWinner[] = [];

  for (const w of newWinners) {
    if (!existingIds.has(w.userId)) {
      existingIds.add(w.userId);
      mergedWinners.push(w);
      newlyAdded.push(w);
    }
    baseTickets[w.userId] = room.ticketsByUser[w.userId] ?? [];
  }

  const summary: RoundSummary = {
    matchId: room.matchId ?? existingSummary?.matchId ?? `match_${Date.now()}`,
    roomCode: room.summary.code,
    endedAt: nowIso,
    totalCalled: room.calledNumbers.length,
    calledNumbers: [...room.calledNumbers],
    winners: mergedWinners,
    winningTicketsByUser: baseTickets,
  };

  room.roundSummary = summary;

  // Thưởng xu và ghi nhận chiến thắng một lần cho mỗi người chơi thật vừa báo KINH
  for (const winner of newlyAdded) {
    const player = room.players.find((p) => p.userId === winner.userId);
    if (!player || player.isBot) continue;
    const userRecord = db.users.find((u) => u.id === winner.userId);
    if (!userRecord) continue;
    userRecord.gamesWon += 1;
    userRecord.dailyWins += 1;
    userRecord.weeklyWins += 1;
    userRecord.monthlyWins += 1;
    userRecord.virtualCoins += winner.coinsRewarded;
  }

  const maxWinners =
    typeof room.summary.maxWinners === 'number' && room.summary.maxWinners >= 1
      ? room.summary.maxWinners
      : 200;
  if (summary.winners.length >= maxWinners && room.summary.status !== 'finished') {
    return finalizeMockRound(db, room, []);
  }

  saveMockDb(db);
  return summary;
}

export function finalizeMockRound(
  db: MockDbState,
  room: MockRoomRecord,
  winners: RoundWinner[]
): RoundSummary {
  const endedAt = new Date().toISOString();
  const existingSummary = room.roundSummary;
  const validExisting =
    existingSummary &&
    (!room.matchId || !existingSummary.matchId || existingSummary.matchId === room.matchId)
      ? existingSummary
      : null;
  const existingWinnerIds = new Set(
    (validExisting ? validExisting.winners : []).map((w) => w.userId)
  );
  const mergedWinners = validExisting ? [...validExisting.winners] : [];
  const winningTicketsByUser: Record<string, LotoTicket[]> = validExisting
    ? { ...validExisting.winningTicketsByUser }
    : {};

  for (const w of winners) {
    if (!existingWinnerIds.has(w.userId)) {
      existingWinnerIds.add(w.userId);
      mergedWinners.push(w);
    }
    winningTicketsByUser[w.userId] = room.ticketsByUser[w.userId] ?? [];
  }

  const summary: RoundSummary = {
    matchId: room.matchId ?? `match_${Date.now()}`,
    roomCode: room.summary.code,
    endedAt,
    totalCalled: room.calledNumbers.length,
    calledNumbers: [...room.calledNumbers],
    winners: mergedWinners,
    winningTicketsByUser,
  };

  room.summary.status = 'finished';
  room.roundSummary = summary;

  const winnerIdSet = new Set(mergedWinners.map((w) => w.userId));
  const alreadyRewardedIds = new Set(
    (validExisting ? validExisting.winners : []).map((w) => w.userId)
  );

  for (const player of room.players) {
    if (player.isBot) continue;
    const userRecord = db.users.find((u) => u.id === player.userId);
    if (!userRecord) continue;

    const isWinner = winnerIdSet.has(player.userId);
    const coinsEarned = isWinner ? 120 : 20;
    userRecord.gamesPlayed += 1;
    if (isWinner && !alreadyRewardedIds.has(player.userId)) {
      userRecord.virtualCoins += coinsEarned;
      userRecord.gamesWon += 1;
      userRecord.dailyWins += 1;
      userRecord.weeklyWins += 1;
      userRecord.monthlyWins += 1;
    } else if (!isWinner) {
      userRecord.virtualCoins += coinsEarned;
    }

    const historyList = db.userHistory[userRecord.id] ?? [];
    historyList.unshift({
      matchId: summary.matchId,
      roomCode: room.summary.code,
      roomName: room.summary.name,
      playedAt: endedAt,
      playerCount: room.players.length,
      ticketsUsed: player.isHost
        ? 0
        : Math.max(1, room.ticketsByUser[player.userId]?.length ?? 1),
      calledCount: room.calledNumbers.length,
      isWinner,
      coinsEarned,
    });
    db.userHistory[userRecord.id] = historyList.slice(0, 20);
  }

  db.matches.unshift({
    matchId: summary.matchId,
    roomCode: room.summary.code,
    roomName: room.summary.name,
    startedAt: room.startedAt ?? endedAt,
    endedAt,
    playerNames: room.players.map((p) => p.displayName),
    winnerNames: mergedWinners.map((w) => w.displayName),
    calledNumbers: [...room.calledNumbers],
  });

  saveMockDb(db);
  return summary;
}

export function checkBotWinnersAfterCall(
  db: MockDbState,
  room: MockRoomRecord
): RoundWinner[] {
  if (!isBotModeEnabled()) return [];
  syncBotMarkedNumbers(room);

  const existingWinnerIds = new Set(
    (room.roundSummary?.matchId === (room.matchId ?? room.roundSummary?.matchId)
      ? room.roundSummary?.winners ?? []
      : []
    ).map((w) => w.userId)
  );

  const foundWinners: RoundWinner[] = [];
  for (const player of room.players) {
    if (
      !player.isBot ||
      player.isHost ||
      player.isEliminated ||
      existingWinnerIds.has(player.userId)
    ) {
      continue;
    }
    const tickets = room.ticketsByUser[player.userId] ?? [];
    for (const ticket of tickets) {
      const check = checkRowWin(ticket, room.calledNumbers);
      if (check.hasWin) {
        const firstRowIdx = check.winningRows[0] ?? 0;
        const winningNumbers = (ticket.grid[firstRowIdx] ?? [])
          .filter((n): n is number => n !== null)
          .sort((a, b) => a - b);
        foundWinners.push({
          userId: player.userId,
          displayName: player.displayName,
          avatarId: player.avatarId,
          ticketId: ticket.id,
          winningRows: check.winningRows,
          winningNumbers,
          coinsRewarded: 120,
        });
        break;
      }
    }
  }
  if (foundWinners.length > 0) {
    recordMockWinners(db, room, foundWinners);
  }
  return foundWinners;
}

export function computeMockAdminStats(db: MockDbState): AdminDashboardStats {
  const today = new Date().toISOString().slice(0, 10);
  const matchesToday = db.matches.filter((m) => m.endedAt.startsWith(today)).length;
  const dailyMatches = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(Date.now() - (6 - idx) * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    const realCount = db.matches.filter((m) => m.endedAt.startsWith(key)).length;
    const baseline = idx === 6 ? matchesToday : [4, 7, 5, 9, 11, 8, 0][idx] ?? 3;
    return {
      date: key,
      label: `${d.getDate()}/${d.getMonth() + 1}`,
      matches: Math.max(realCount, baseline),
    };
  });

  return {
    onlineUsers: db.users.filter((u) => u.status === 'Active').length + 4,
    activeRooms: db.rooms.length,
    matchesToday: Math.max(matchesToday, 6),
    pendingReports: db.reports.filter((r) => r.status === 'Pending').length,
    totalUsers: db.users.length,
    dailyMatches,
  };
}
