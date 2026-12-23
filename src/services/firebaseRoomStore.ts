import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  checkRowWin,
  generateUniqueTickets,
  getTicketSignature,
} from '../game/rules';
import type {
  CallMode,
  CallSpeed,
  ClaimKinhResult,
  CreateRoomRequest,
  LotoTicket,
  MarkMode,
  RoomDetail,
  RoomPlayer,
  RoomStatus,
  RoomSummary,
  RoundSummary,
  RoundWinner,
  TicketGrid,
  User,
} from '../types';
import { ServiceError } from './apiClient';
import {
  MAX_PLAYER_BOTS_PER_ROOM,
  isBotModeEnabled,
  pickNextBotPlayerForRoom,
} from './botScript';
import {
  readCachedRoomRoster,
  saveCachedRoomRoster,
  clearCachedRoomRoster,
} from '../utils/activeRoomStorage';
import {
  OperationType,
  db,
  ensureAnonymousAuth,
  handleFirestoreError,
  sha256Hex,
} from './firebase';

const ROOMS_COLLECTION = 'rooms';
const PLAYERS_SUBCOLLECTION = 'players';
const ROSTER_SUBCOLLECTION = 'roster';
const ROSTER_DOC_ID = 'current';
const CLAIMS_SUBCOLLECTION = 'claims';

export interface FirestoreRosterEntry {
  userId: string;
  displayName: string;
  avatarId: string;
  isHost: boolean;
  isBot: boolean;
  ticketCount: number;
}

export interface FirestoreRosterDoc {
  roomCode: string;
  matchId: string;
  playerCount: number;
  players: FirestoreRosterEntry[];
  updatedAt?: Timestamp | null;
}

export type KinhClaimStatus = 'pending' | 'approved' | 'rejected' | 'eliminated';

export interface FirestoreKinhClaimDoc {
  userId: string;
  matchId: string;
  ticketId: string;
  displayName: string;
  avatarId: string;
  status: KinhClaimStatus;
  reason?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface FirestoreTicketSnapshot {
  id: string;
  seed: number;
  cells: (number | null)[];
}

interface FirestoreRoundSummary {
  matchId: string;
  roomCode: string;
  endedAt: string;
  totalCalled: number;
  calledNumbers: number[];
  winners: RoundWinner[];
  winningTicketsByUser: Record<string, FirestoreTicketSnapshot[]>;
}

interface FirestoreRoomDoc {
  code: string;
  name: string;
  hostId: string;
  hostName: string;
  isPublic: boolean;
  hasPassword: boolean;
  passwordHash: string;
  maxPlayers: number;
  maxWinners?: number;
  playerCount: number;
  status: RoomStatus;
  callSpeed: CallSpeed;
  callMode: CallMode;
  kickOnFalseKinh: boolean;
  calledNumbers: number[];
  eliminatedUserIds: string[];
  matchId: string | null;
  startedAt: string | null;
  roundSummary?: FirestoreRoundSummary | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface FirestorePlayerDoc {
  userId: string;
  displayName: string;
  avatarId: string;
  isHost: boolean;
  isReady: boolean;
  isBot: boolean;
  isEliminated: boolean;
  ticketCount: number;
  markMode: MarkMode;
  virtualCoins: number;
  ticketId: string;
  ticketSeed: number;
  ticketCells: (number | null)[];
  ticketSignature: string;
  markedNumbers: number[];
  joinedAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

function isValidRoomCode(code: string): boolean {
  return /^[A-Z0-9]{4,10}$/.test(code);
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function clampString(value: string, maxLen: number, fallback = ''): string {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function gridToFlatCells(grid: TicketGrid): (number | null)[] {
  const cells: (number | null)[] = [];
  for (let r = 0; r < 9; r++) {
    const row = grid[r] ?? [];
    for (let c = 0; c < 9; c++) {
      cells.push(row[c] ?? null);
    }
  }
  return cells;
}

function flatCellsToGrid(cells: (number | null)[]): TicketGrid {
  const grid: TicketGrid = [];
  for (let r = 0; r < 9; r++) {
    const row: (number | null)[] = [];
    for (let c = 0; c < 9; c++) {
      row.push(cells[r * 9 + c] ?? null);
    }
    grid.push(row);
  }
  return grid;
}

function ticketFromPlayerDoc(p: FirestorePlayerDoc): LotoTicket | null {
  if (!p.ticketId || !Array.isArray(p.ticketCells) || p.ticketCells.length !== 81) {
    return null;
  }
  return {
    id: p.ticketId,
    seed: p.ticketSeed,
    grid: flatCellsToGrid(p.ticketCells),
  };
}

function toFirestoreRoundSummary(summary: RoundSummary): FirestoreRoundSummary {
  const winningTicketsByUser: Record<string, FirestoreTicketSnapshot[]> = {};
  for (const [uid, tickets] of Object.entries(summary.winningTicketsByUser)) {
    winningTicketsByUser[uid] = tickets.map((t) => ({
      id: t.id,
      seed: t.seed,
      cells: gridToFlatCells(t.grid),
    }));
  }
  return {
    matchId: summary.matchId,
    roomCode: summary.roomCode,
    endedAt: summary.endedAt,
    totalCalled: summary.totalCalled,
    calledNumbers: summary.calledNumbers.slice(0, 90),
    winners: summary.winners,
    winningTicketsByUser,
  };
}

function fromFirestoreRoundSummary(
  raw: FirestoreRoundSummary | null | undefined
): RoundSummary | null {
  if (!raw) return null;
  const winningTicketsByUser: Record<string, LotoTicket[]> = {};
  for (const [uid, list] of Object.entries(raw.winningTicketsByUser ?? {})) {
    winningTicketsByUser[uid] = list
      .filter((t) => Array.isArray(t.cells) && t.cells.length === 81)
      .map((t) => ({
        id: t.id,
        seed: t.seed,
        grid: flatCellsToGrid(t.cells),
      }));
  }
  return {
    matchId: raw.matchId,
    roomCode: raw.roomCode,
    endedAt: raw.endedAt,
    totalCalled: raw.totalCalled,
    calledNumbers: raw.calledNumbers ?? [],
    winners: raw.winners ?? [],
    winningTicketsByUser,
  };
}

function timestampToIso(ts: Timestamp | null | undefined): string {
  if (ts && typeof ts.toDate === 'function') {
    return ts.toDate().toISOString();
  }
  return new Date().toISOString();
}

function toRoomSummary(room: FirestoreRoomDoc, playerCountOverride?: number): RoomSummary {
  return {
    code: room.code,
    name: room.name,
    hostId: room.hostId,
    hostName: room.hostName,
    isPublic: room.isPublic,
    hasPassword: room.hasPassword,
    maxPlayers: room.maxPlayers,
    maxWinners:
      typeof room.maxWinners === 'number' && room.maxWinners >= 1
        ? room.maxWinners
        : 200,
    playerCount: playerCountOverride ?? room.playerCount,
    status: room.status,
    callSpeed: room.callSpeed,
    callMode: room.callMode,
    createdAt: timestampToIso(room.createdAt),
  };
}

function toRoomPlayer(p: FirestorePlayerDoc): RoomPlayer {
  return {
    userId: p.userId,
    displayName: p.displayName,
    avatarId: p.avatarId,
    isHost: p.isHost,
    isReady: p.isReady,
    isBot: p.isBot,
    isEliminated: p.isEliminated,
    ticketCount: p.ticketCount,
    markMode: p.markMode,
    virtualCoins: p.virtualCoins,
  };
}

function toRosterEntry(p: FirestorePlayerDoc): FirestoreRosterEntry {
  return {
    userId: p.userId,
    displayName: p.displayName,
    avatarId: p.avatarId,
    isHost: p.isHost,
    isBot: p.isBot,
    ticketCount: p.isHost ? 0 : 1,
  };
}

function rosterEntryToRoomPlayer(entry: FirestoreRosterEntry): RoomPlayer {
  return {
    userId: entry.userId,
    displayName: entry.displayName,
    avatarId: entry.avatarId,
    isHost: entry.isHost,
    isReady: true,
    isBot: entry.isBot,
    isEliminated: false,
    ticketCount: entry.ticketCount,
    markMode: 'auto',
    virtualCoins: 0,
  };
}

function generateCryptoSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return (arr[0] ?? Date.now()) & 0x7fffffff;
  }
  return Math.floor(Math.random() * 0x7fffffff);
}

export interface FirestoreRoomLiteUpdate {
  room: RoomSummary;
  kickOnFalseKinh: boolean;
  calledNumbers: number[];
  eliminatedUserIds: string[];
  matchId: string | null;
  startedAt: string | null;
  roundSummary: RoundSummary | null;
  myPlayer: RoomPlayer | null;
  myTicket: LotoTicket | null;
  myMarkedNumbers: number[];
  hasMyPlayerSnapshot: boolean;
}

export interface FirestoreRoomSummaryMeta {
  room: RoomSummary;
  matchId: string | null;
}

function makeHostPlaceholderPlayer(room: FirestoreRoomDoc): RoomPlayer {
  return {
    userId: room.hostId,
    displayName: room.hostName,
    avatarId: 'crown',
    isHost: true,
    isReady: true,
    isBot: false,
    isEliminated: false,
    ticketCount: 0,
    markMode: 'auto',
    virtualCoins: 0,
  };
}

function buildDetailFromDocs(
  room: FirestoreRoomDoc,
  playerDocs: FirestorePlayerDoc[],
  viewerId: string | null,
  playerCountOverride?: number
): RoomDetail {
  const sortedPlayers = [...playerDocs]
    .map(toRoomPlayer)
    .sort((a, b) => {
      if (a.isHost && !b.isHost) return -1;
      if (!a.isHost && b.isHost) return 1;
      return 0;
    });

  const meDoc = viewerId
    ? playerDocs.find((p) => p.userId === viewerId) ?? null
    : null;
  const myTicket = meDoc && !meDoc.isHost ? ticketFromPlayerDoc(meDoc) : null;
  const calledNumbers = Array.isArray(room.calledNumbers) ? room.calledNumbers : [];

  return {
    room: toRoomSummary(room, playerCountOverride ?? playerDocs.length),
    kickOnFalseKinh: room.kickOnFalseKinh,
    players: sortedPlayers,
    gameState: {
      roomCode: room.code,
      status: room.status,
      matchId: room.matchId || null,
      calledNumbers: [...calledNumbers],
      lastCalledNumber:
        calledNumbers.length > 0
          ? calledNumbers[calledNumbers.length - 1] ?? null
          : null,
      startedAt: room.startedAt || null,
      myTickets: myTicket ? [myTicket] : [],
      candidateTickets: [],
      myMarkedNumbers: meDoc && !meDoc.isHost ? meDoc.markedNumbers ?? [] : [],
      eliminatedUserIds: Array.isArray(room.eliminatedUserIds)
        ? room.eliminatedUserIds
        : [],
      roundSummary: fromFirestoreRoundSummary(room.roundSummary),
    },
  };
}

function requireDb() {
  if (!db) {
    throw new ServiceError('Firebase chưa được cấu hình.', 'FIREBASE_NOT_CONFIGURED', 503);
  }
  return db;
}

function isRoomCodeInvalidError(code: string): boolean {
  return !isValidRoomCode(code);
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)]!;
  }
  return code;
}

function collectSignaturesFromPlayers(
  playerDocs: FirestorePlayerDoc[],
  excludeUserId?: string
): Set<string> {
  const used = new Set<string>();
  for (const p of playerDocs) {
    if (excludeUserId && p.userId === excludeUserId) continue;
    if (p.ticketSignature) {
      used.add(p.ticketSignature);
    }
  }
  return used;
}

function buildRoundSummaryForWinner(
  room: FirestoreRoomDoc,
  winners: RoundWinner[],
  winningTicketsByUser: Record<string, LotoTicket[]>
): RoundSummary {
  return {
    matchId: room.matchId || `match_${Date.now()}`,
    roomCode: room.code,
    endedAt: new Date().toISOString(),
    totalCalled: room.calledNumbers.length,
    calledNumbers: [...room.calledNumbers],
    winners,
    winningTicketsByUser,
  };
}

function mergeRoundSummaryWinners(
  room: FirestoreRoomDoc,
  newWinners: RoundWinner[],
  newTicketsByUser: Record<string, LotoTicket[]>
): RoundSummary {
  const existingSummary = fromFirestoreRoundSummary(room.roundSummary);
  const validExisting =
    existingSummary &&
    (!room.matchId || !existingSummary.matchId || existingSummary.matchId === room.matchId)
      ? existingSummary
      : null;
  const baseWinners = validExisting ? validExisting.winners : [];
  const baseTickets = validExisting ? { ...validExisting.winningTicketsByUser } : {};
  const existingIds = new Set(baseWinners.map((w) => w.userId));
  const mergedWinners = [...baseWinners];

  for (const w of newWinners) {
    if (!existingIds.has(w.userId)) {
      existingIds.add(w.userId);
      mergedWinners.push(w);
    }
    if (newTicketsByUser[w.userId]) {
      baseTickets[w.userId] = newTicketsByUser[w.userId]!;
    }
  }

  return buildRoundSummaryForWinner(room, mergedWinners, baseTickets);
}

function extractMatchingWinnerSnapshot(
  room: FirestoreRoomDoc,
  uid: string
): { isWinner: boolean; ticket: LotoTicket | null } {
  const summary = fromFirestoreRoundSummary(room.roundSummary);
  if (!summary) return { isWinner: false, ticket: null };
  const matchesCurrentMatch =
    room.status === 'finished' ||
    !room.matchId ||
    !summary.matchId ||
    summary.matchId === room.matchId;
  if (!matchesCurrentMatch) return { isWinner: false, ticket: null };

  const winnerEntry = summary.winners.find((w) => w.userId === uid);
  if (!winnerEntry) return { isWinner: false, ticket: null };
  const savedTickets = summary.winningTicketsByUser[uid] ?? [];
  const exactTicket =
    savedTickets.find((t) => t.id === winnerEntry.ticketId) ?? savedTickets[0] ?? null;
  return { isWinner: true, ticket: exactTicket };
}

export async function listPublicRoomsFirestore(): Promise<RoomSummary[]> {
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) return [];
  const path = ROOMS_COLLECTION;
  try {
    const q = query(
      collection(firestore, ROOMS_COLLECTION),
      where('isPublic', '==', true),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => toRoomSummary(d.data() as FirestoreRoomDoc))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getRoomSummaryFirestore(
  rawCode: string
): Promise<FirestoreRoomSummaryMeta | null> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return null;
  const firestore = requireDb();
  await ensureAnonymousAuth();
  const roomPath = `${ROOMS_COLLECTION}/${code}`;
  try {
    const roomSnap = await getDoc(doc(firestore, ROOMS_COLLECTION, code));
    if (!roomSnap.exists()) return null;
    const roomData = roomSnap.data() as FirestoreRoomDoc;
    return {
      room: toRoomSummary(roomData),
      matchId: roomData.matchId || null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, roomPath);
  }
}

export async function getRoomRosterFirestore(
  rawCode: string,
  matchId: string | null | undefined,
  options?: { forceRefresh?: boolean }
): Promise<RoomPlayer[] | null> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code) || !matchId) return null;
  if (!options?.forceRefresh) {
    const cached = readCachedRoomRoster(code, matchId);
    if (cached && cached.players.length > 0) {
      return cached.players;
    }
  }
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) return null;
  try {
    const snap = await getDoc(
      doc(firestore, ROOMS_COLLECTION, code, ROSTER_SUBCOLLECTION, ROSTER_DOC_ID)
    );
    if (!snap.exists()) return null;
    const data = snap.data() as FirestoreRosterDoc;
    if (!Array.isArray(data.players) || data.players.length === 0) return null;
    const mapped = data.players
      .map(rosterEntryToRoomPlayer)
      .sort((a, b) => {
        if (a.isHost && !b.isHost) return -1;
        if (!a.isHost && b.isHost) return 1;
        return 0;
      });
    saveCachedRoomRoster(code, data.matchId || matchId, mapped, data.playerCount || mapped.length);
    return mapped;
  } catch {
    return null;
  }
}

export async function listRoomPlayersFirestore(rawCode: string): Promise<RoomPlayer[]> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return [];
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) return [];
  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) return [];
  const roomData = roomSnap.data() as FirestoreRoomDoc;

  // Khi đang chơi hoặc đã kết thúc, ưu tiên đọc duy nhất 1 document roster/current (cache theo matchId)
  if (roomData.status !== 'waiting' && roomData.matchId) {
    const roster = await getRoomRosterFirestore(code, roomData.matchId, {
      forceRefresh: true,
    });
    if (roster) return roster;
  }

  // Chỉ chủ phòng mới được quyền liệt kê trực tiếp subcollection players (chặn phá quota)
  if (roomData.hostId !== uid) {
    return [];
  }

  const playersPath = `${ROOMS_COLLECTION}/${code}/${PLAYERS_SUBCOLLECTION}`;
  try {
    const playersSnap = await getDocs(
      query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
    );
    return playersSnap.docs
      .map((d) => toRoomPlayer(d.data() as FirestorePlayerDoc))
      .sort((a, b) => {
        if (a.isHost && !b.isHost) return -1;
        if (!a.isHost && b.isHost) return 1;
        return 0;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, playersPath);
  }
}

export async function getRoomFirestore(
  rawCode: string,
  viewerId: string | null
): Promise<RoomDetail | null> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return null;
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  const resolvedUid = fbUser ? sanitizeId(fbUser.uid) : viewerId ? sanitizeId(viewerId) : null;
  const roomPath = `${ROOMS_COLLECTION}/${code}`;
  let roomData: FirestoreRoomDoc;
  try {
    const roomSnap = await getDoc(doc(firestore, ROOMS_COLLECTION, code));
    if (!roomSnap.exists()) return null;
    roomData = roomSnap.data() as FirestoreRoomDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, roomPath);
  }

  if (resolvedUid && roomData.hostId === resolvedUid && roomData.status === 'waiting') {
    const playersPath = `${roomPath}/${PLAYERS_SUBCOLLECTION}`;
    try {
      const playersSnap = await getDocs(
        query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
      );
      const playerDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);
      return buildDetailFromDocs(roomData, playerDocs, resolvedUid);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, playersPath);
    }
  }

  // Non-host (hoặc phòng đang chơi): KHÔNG tải subcollection players!
  let myDoc: FirestorePlayerDoc | null = null;
  if (resolvedUid) {
    try {
      const mySnap = await getDoc(
        doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, resolvedUid)
      );
      if (mySnap.exists()) {
        myDoc = mySnap.data() as FirestorePlayerDoc;
      }
    } catch {
      myDoc = null;
    }
  }

  let rosterPlayers: RoomPlayer[] | null = null;
  if (roomData.status !== 'waiting' && roomData.matchId && myDoc) {
    rosterPlayers = await getRoomRosterFirestore(code, roomData.matchId);
  }

  const players: RoomPlayer[] = rosterPlayers
    ? rosterPlayers
    : myDoc
    ? myDoc.isHost
      ? [toRoomPlayer(myDoc)]
      : [makeHostPlaceholderPlayer(roomData), toRoomPlayer(myDoc)]
    : [makeHostPlaceholderPlayer(roomData)];
  const myTicket = myDoc && !myDoc.isHost ? ticketFromPlayerDoc(myDoc) : null;
  const calledNumbers = Array.isArray(roomData.calledNumbers) ? roomData.calledNumbers : [];

  return {
    room: toRoomSummary(roomData, roomData.playerCount),
    kickOnFalseKinh: roomData.kickOnFalseKinh,
    players,
    gameState: {
      roomCode: roomData.code,
      status: roomData.status,
      matchId: roomData.matchId || null,
      calledNumbers: [...calledNumbers],
      lastCalledNumber:
        calledNumbers.length > 0
          ? calledNumbers[calledNumbers.length - 1] ?? null
          : null,
      startedAt: roomData.startedAt || null,
      myTickets: myTicket ? [myTicket] : [],
      candidateTickets: [],
      myMarkedNumbers: myDoc && !myDoc.isHost ? myDoc.markedNumbers ?? [] : [],
      eliminatedUserIds: Array.isArray(roomData.eliminatedUserIds)
        ? roomData.eliminatedUserIds
        : [],
      roundSummary: fromFirestoreRoundSummary(roomData.roundSummary),
    },
  };
}

export async function createRoomFirestore(
  req: CreateRoomRequest,
  user: User
): Promise<RoomDetail> {
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) {
    throw new ServiceError(
      'Chưa bật Anonymous Auth trên Firebase.',
      'FIREBASE_ANON_AUTH_DISABLED',
      401
    );
  }

  const code = generateRoomCode();
  const roomPath = `${ROOMS_COLLECTION}/${code}`;
  const hostId = sanitizeId(fbUser.uid);
  const hostName = clampString(user.displayName, 40, 'Chủ phòng');
  const roomName = clampString(req.name, 60, `Phòng của ${hostName}`);
  const passwordHash = req.password?.trim() ? await sha256Hex(req.password) : '';
  const maxPlayers = Math.min(200, Math.max(2, Math.round(req.maxPlayers)));
  const maxAllowedWinners = Math.max(1, Math.min(200, maxPlayers - 1));
  const maxWinners = Math.min(
    maxAllowedWinners,
    Math.max(1, Math.round(req.maxWinners ?? 1))
  );

  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const hostPlayerRef = doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, hostId);

  const now = serverTimestamp();
  const roomPayload: FirestoreRoomDoc = {
    code,
    name: roomName,
    hostId,
    hostName,
    isPublic: Boolean(req.isPublic),
    hasPassword: Boolean(passwordHash),
    passwordHash,
    maxPlayers,
    maxWinners,
    playerCount: 1,
    status: 'waiting',
    callSpeed: req.callSpeed,
    callMode: req.callMode,
    kickOnFalseKinh: Boolean(req.kickOnFalseKinh),
    calledNumbers: [],
    eliminatedUserIds: [],
    matchId: '',
    startedAt: '',
    roundSummary: null,
    createdAt: now as Timestamp,
    updatedAt: now as Timestamp,
  };

  const hostPlayerPayload: FirestorePlayerDoc = {
    userId: hostId,
    displayName: hostName,
    avatarId: sanitizeId(user.avatarId || 'hat').slice(0, 32),
    isHost: true,
    isReady: true,
    isBot: false,
    isEliminated: false,
    ticketCount: 0,
    markMode: 'auto',
    virtualCoins: Math.max(0, Math.min(10_000_000, Math.round(user.virtualCoins || 0))),
    ticketId: '',
    ticketSeed: 0,
    ticketCells: [],
    ticketSignature: '',
    markedNumbers: [],
    joinedAt: now as Timestamp,
    updatedAt: now as Timestamp,
  };

  try {
    const batch = writeBatch(firestore);
    batch.set(roomRef, roomPayload);
    batch.set(hostPlayerRef, hostPlayerPayload);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, roomPath);
  }

  return buildDetailFromDocs(
    { ...roomPayload, createdAt: null, updatedAt: null },
    [{ ...hostPlayerPayload, joinedAt: null, updatedAt: null }],
    hostId
  );
}

export async function joinRoomFirestore(
  rawCode: string,
  user: User,
  password?: string
): Promise<RoomDetail | null> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return null;
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) {
    throw new ServiceError(
      'Chưa bật Anonymous Auth trên Firebase.',
      'FIREBASE_ANON_AUTH_DISABLED',
      401
    );
  }

  const roomPath = `${ROOMS_COLLECTION}/${code}`;
  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const playersRef = collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION);
  const myPlayerRef = doc(playersRef, uid);

  // Đọc song song đúng 2 document (phòng + người chơi hiện tại) thay vì tải toàn bộ 200 players
  const [roomSnap, myPlayerSnap] = await (async () => {
    try {
      return await Promise.all([getDoc(roomRef), getDoc(myPlayerRef)]);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, roomPath);
    }
  })();

  if (!roomSnap.exists()) return null;
  const roomData = roomSnap.data() as FirestoreRoomDoc;
  const winnerSnapshot = extractMatchingWinnerSnapshot(roomData, uid);

  if (myPlayerSnap.exists()) {
    const myDoc = myPlayerSnap.data() as FirestorePlayerDoc;
    const myPlayer = toRoomPlayer(myDoc);
    const rawMyTicket = myPlayer.isHost ? null : ticketFromPlayerDoc(myDoc);
    const myTicket = myPlayer.isHost
      ? null
      : winnerSnapshot.isWinner && winnerSnapshot.ticket
      ? winnerSnapshot.ticket
      : rawMyTicket;
    const players = myPlayer.isHost
      ? [myPlayer]
      : [makeHostPlaceholderPlayer(roomData), myPlayer];
    const calledNumbers = Array.isArray(roomData.calledNumbers)
      ? roomData.calledNumbers
      : [];
    return {
      room: toRoomSummary(roomData, roomData.playerCount),
      kickOnFalseKinh: roomData.kickOnFalseKinh,
      players,
      gameState: {
        roomCode: roomData.code,
        status: roomData.status,
        matchId: roomData.matchId || null,
        calledNumbers: [...calledNumbers],
        lastCalledNumber:
          calledNumbers.length > 0
            ? calledNumbers[calledNumbers.length - 1] ?? null
            : null,
        startedAt: roomData.startedAt || null,
        myTickets: myTicket ? [myTicket] : [],
        candidateTickets: [],
        myMarkedNumbers: myPlayer.isHost ? [] : myDoc.markedNumbers ?? [],
        eliminatedUserIds: Array.isArray(roomData.eliminatedUserIds)
          ? roomData.eliminatedUserIds
          : [],
        roundSummary: fromFirestoreRoundSummary(roomData.roundSummary),
      },
    };
  }

  // Khi phòng đã bắt đầu, khóa hoàn toàn người mới — chỉ người đã có tài liệu player cũ mới được vào lại
  if (roomData.status !== 'waiting') {
    throw new ServiceError(
      roomData.status === 'finished'
        ? 'Ván đấu đã kết thúc, không thể tham gia mới.'
        : 'Phòng đã bắt đầu ván đấu, không thể tham gia mới.',
      'ROOM_LOCKED',
      403
    );
  }

  if (roomData.hasPassword && roomData.passwordHash) {
    const providedHash = await sha256Hex(password ?? '');
    if (providedHash !== roomData.passwordHash) {
      throw new ServiceError('Mật khẩu phòng không đúng.', 'INVALID_ROOM_PASSWORD', 403);
    }
  }

  if (roomData.playerCount >= roomData.maxPlayers) {
    throw new ServiceError('Phòng đã đầy người chơi.', 'ROOM_FULL', 409);
  }

  const isHost = roomData.hostId === uid;
  let ticket: LotoTicket | null = null;
  let ticketSignature = '';

  if (!isHost) {
    // Tạo tờ vé với seed ngẫu nhiên mật mã học (0 query list players); host sẽ lọc trùng khi bấm Bắt đầu
    const generated = generateUniqueTickets(1, new Set(), generateCryptoSeed())[0] ?? null;
    ticket = generated;
    ticketSignature = generated ? getTicketSignature(generated).slice(0, 300) : '';
  }

  const now = serverTimestamp();
  const newPlayerPayload: FirestorePlayerDoc = {
    userId: uid,
    displayName: clampString(user.displayName, 40, 'Người chơi'),
    avatarId: sanitizeId(user.avatarId || 'hat').slice(0, 32),
    isHost,
    isReady: true,
    isBot: false,
    isEliminated: false,
    ticketCount: isHost ? 0 : ticket ? 1 : 0,
    markMode: 'auto',
    virtualCoins: Math.max(0, Math.min(10_000_000, Math.round(user.virtualCoins || 0))),
    ticketId: ticket ? ticket.id.slice(0, 64) : '',
    ticketSeed: ticket ? Math.round(ticket.seed) : 0,
    ticketCells: ticket ? gridToFlatCells(ticket.grid) : [],
    ticketSignature,
    markedNumbers: [],
    joinedAt: now as Timestamp,
    updatedAt: now as Timestamp,
  };

  let finalRoomData: FirestoreRoomDoc = roomData;
  let finalPlayerDoc: FirestorePlayerDoc = {
    ...newPlayerPayload,
    joinedAt: null,
    updatedAt: null,
  };

  try {
    await runTransaction(firestore, async (tx) => {
      const [txRoomSnap, txMySnap] = await Promise.all([
        tx.get(roomRef),
        tx.get(myPlayerRef),
      ]);
      if (!txRoomSnap.exists()) {
        throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
      }
      const latestRoom = txRoomSnap.data() as FirestoreRoomDoc;
      if (txMySnap.exists()) {
        finalRoomData = latestRoom;
        finalPlayerDoc = txMySnap.data() as FirestorePlayerDoc;
        return;
      }
      if (latestRoom.status !== 'waiting') {
        throw new ServiceError(
          'Phòng đã bắt đầu ván đấu, không thể tham gia mới.',
          'ROOM_LOCKED',
          403
        );
      }
      if (latestRoom.playerCount >= latestRoom.maxPlayers) {
        throw new ServiceError('Phòng đã đầy người chơi.', 'ROOM_FULL', 409);
      }

      // Bỏ việc người chơi tự tăng playerCount trên doc phòng: host tự đếm & ghi mỗi 15 giây
      tx.set(myPlayerRef, newPlayerPayload);
      finalRoomData = latestRoom;
      finalPlayerDoc = { ...newPlayerPayload, joinedAt: null, updatedAt: null };
    });
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    handleFirestoreError(err, OperationType.WRITE, `${roomPath}/${PLAYERS_SUBCOLLECTION}/${uid}`);
  }

  const hostSummary = makeHostPlaceholderPlayer(finalRoomData);
  const myPlayer = toRoomPlayer(finalPlayerDoc);
  const players = myPlayer.isHost ? [myPlayer] : [hostSummary, myPlayer];
  const myTicket = myPlayer.isHost ? null : ticketFromPlayerDoc(finalPlayerDoc);
  const calledNumbers = Array.isArray(finalRoomData.calledNumbers)
    ? finalRoomData.calledNumbers
    : [];

  return {
    room: toRoomSummary(finalRoomData, finalRoomData.playerCount),
    kickOnFalseKinh: finalRoomData.kickOnFalseKinh,
    players,
    gameState: {
      roomCode: finalRoomData.code,
      status: finalRoomData.status,
      matchId: finalRoomData.matchId || null,
      calledNumbers: [...calledNumbers],
      lastCalledNumber:
        calledNumbers.length > 0
          ? calledNumbers[calledNumbers.length - 1] ?? null
          : null,
      startedAt: finalRoomData.startedAt || null,
      myTickets: myTicket ? [myTicket] : [],
      candidateTickets: [],
      myMarkedNumbers: myPlayer.isHost ? [] : finalPlayerDoc.markedNumbers ?? [],
      eliminatedUserIds: Array.isArray(finalRoomData.eliminatedUserIds)
        ? finalRoomData.eliminatedUserIds
        : [],
      roundSummary: fromFirestoreRoundSummary(finalRoomData.roundSummary),
    },
  };
}

export async function leaveRoomFirestore(rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return;
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) return;

  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const playerRef = doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, uid);

  try {
    await runTransaction(firestore, async (tx) => {
      const [roomSnap, playerSnap] = await Promise.all([
        tx.get(roomRef),
        tx.get(playerRef),
      ]);
      if (!roomSnap.exists() || !playerSnap.exists()) return;
      const roomData = roomSnap.data() as FirestoreRoomDoc;
      // Khi ván đã bắt đầu, GIỮ NGUYÊN document player để người bị thoát vào lại được
      if (roomData.status !== 'waiting') return;
      // Chỉ xóa doc player; không tự giảm playerCount (host đếm & cập nhật mỗi 15 giây)
      tx.delete(playerRef);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${ROOMS_COLLECTION}/${code}/${PLAYERS_SUBCOLLECTION}/${uid}`);
  }
}

export async function updateRoomPlayerCountFirestore(
  rawCode: string,
  playerCount: number
): Promise<void> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return;
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) return;
  const safeCount = Math.max(0, Math.min(200, Math.round(playerCount)));
  const roomPath = `${ROOMS_COLLECTION}/${code}`;
  try {
    await updateDoc(doc(firestore, ROOMS_COLLECTION, code), {
      playerCount: safeCount,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Không cập nhật được playerCount định kỳ:', roomPath, err);
  }
}

export function subscribeRoomPlayersHostFirestore(
  rawCode: string,
  callbacks: {
    onPlayers: (players: RoomPlayer[], count: number) => void;
    onError?: (err: Error) => void;
  }
): Unsubscribe {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  const playersPath = `${ROOMS_COLLECTION}/${code}/${PLAYERS_SUBCOLLECTION}`;
  return onSnapshot(
    query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200)),
    (snap) => {
      const players = snap.docs
        .map((d) => toRoomPlayer(d.data() as FirestorePlayerDoc))
        .sort((a, b) => {
          if (a.isHost && !b.isHost) return -1;
          if (!a.isHost && b.isHost) return 1;
          return 0;
        });
      callbacks.onPlayers(players, players.length);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, playersPath);
      } catch (wrapped) {
        callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updatePlayerSetupFirestore(
  rawCode: string,
  markMode: MarkMode
): Promise<void> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return;
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) {
    throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
  }
  const uid = sanitizeId(fbUser.uid);
  const path = `${ROOMS_COLLECTION}/${code}/${PLAYERS_SUBCOLLECTION}/${uid}`;
  try {
    await updateDoc(doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, uid), {
      markMode,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function syncPlayerDisplayNameFirestore(
  rawCode: string,
  newDisplayName: string
): Promise<{ found: boolean; roomStatus: RoomStatus | null; isHost: boolean }> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) {
    return { found: false, roomStatus: null, isHost: false };
  }
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) {
    return { found: false, roomStatus: null, isHost: false };
  }
  const uid = sanitizeId(fbUser.uid);
  const clampedName = clampString(newDisplayName, 40, 'Người chơi');
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const playerRef = doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, uid);
  const path = `${ROOMS_COLLECTION}/${code}`;

  try {
    return await runTransaction(firestore, async (tx) => {
      const [roomSnap, playerSnap] = await Promise.all([
        tx.get(roomRef),
        tx.get(playerRef),
      ]);
      if (!roomSnap.exists()) {
        return { found: false, roomStatus: null, isHost: false };
      }
      const roomData = roomSnap.data() as FirestoreRoomDoc;
      const isHost = roomData.hostId === uid;
      const inRoom = playerSnap.exists();

      if (inRoom && roomData.status === 'playing') {
        throw new ServiceError(
          'Không thể đổi tên khi ván đấu đang diễn ra. Hãy rời phòng hoặc chờ kết thúc ván.',
          'CANNOT_RENAME_WHILE_PLAYING',
          409
        );
      }

      if (roomData.status === 'waiting') {
        if (playerSnap.exists()) {
          tx.update(playerRef, {
            displayName: clampedName,
            updatedAt: serverTimestamp(),
          });
        }
        if (isHost) {
          tx.update(roomRef, {
            hostName: clampedName,
            updatedAt: serverTimestamp(),
          });
        }
      }

      return { found: true, roomStatus: roomData.status, isHost };
    });
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function syncMarkedNumbersFirestore(
  _rawCode: string,
  _markedNumbers: number[]
): Promise<void> {
  // Các số tự đánh dấu được lưu cục bộ (localStorage) để tránh phát sinh hàng trăm nghìn
  // lượt đọc/đẩy realtime khi phòng có tới 200 người chơi trên gói Firebase miễn phí.
}

export async function addBotPlayersFirestore(
  rawCode: string,
  count = 1
): Promise<RoomDetail | null> {
  if (!isBotModeEnabled()) {
    throw new ServiceError(
      'Chế độ Bot đang tắt. Vui lòng bật Chế độ Bot trong menu trước.',
      'BOT_MODE_DISABLED',
      400
    );
  }
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return null;
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) {
    throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
  }
  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) return null;
  const roomData = roomSnap.data() as FirestoreRoomDoc;

  if (roomData.hostId !== uid) {
    throw new ServiceError('Chỉ chủ phòng mới có thể thêm Bot vào phòng.', 'FORBIDDEN', 403);
  }
  if (roomData.status !== 'waiting') {
    throw new ServiceError(
      'Chỉ có thể thêm Bot khi phòng đang ở trạng thái chờ.',
      'MATCH_IN_PROGRESS',
      400
    );
  }

  const playersRef = collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION);
  const playersSnap = await getDocs(query(playersRef, limit(200)));
  const existingDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);
  const currentBotCount = existingDocs.filter((p) => p.isBot && !p.isHost).length;

  if (currentBotCount >= MAX_PLAYER_BOTS_PER_ROOM) {
    throw new ServiceError(
      `Mỗi phòng chỉ được thêm tối đa ${MAX_PLAYER_BOTS_PER_ROOM} Bot chơi Lô Tô.`,
      'MAX_BOTS_REACHED',
      400
    );
  }

  const availableSlots = roomData.maxPlayers - existingDocs.length;
  if (availableSlots <= 0) {
    throw new ServiceError('Phòng đã đầy người chơi.', 'ROOM_FULL', 409);
  }

  const toAdd = Math.min(
    Math.max(1, Math.floor(count)),
    MAX_PLAYER_BOTS_PER_ROOM - currentBotCount,
    availableSlots
  );

  const usedSignatures = collectSignaturesFromPlayers(existingDocs);
  const pseudoRoom = {
    players: existingDocs.map(toRoomPlayer),
  };

  const now = serverTimestamp();
  const batch = writeBatch(firestore);
  for (let i = 0; i < toAdd; i++) {
    const bot = pickNextBotPlayerForRoom(pseudoRoom);
    pseudoRoom.players.push(bot);
    const ticket = generateUniqueTickets(1, usedSignatures)[0]!;
    const sig = getTicketSignature(ticket).slice(0, 300);
    usedSignatures.add(sig);

    const botDoc: FirestorePlayerDoc = {
      userId: sanitizeId(bot.userId),
      displayName: clampString(bot.displayName, 40, 'Bot Lô Tô'),
      avatarId: sanitizeId(bot.avatarId).slice(0, 32),
      isHost: false,
      isReady: true,
      isBot: true,
      isEliminated: false,
      ticketCount: 1,
      markMode: 'auto',
      virtualCoins: 0,
      ticketId: ticket.id.slice(0, 64),
      ticketSeed: Math.round(ticket.seed),
      ticketCells: gridToFlatCells(ticket.grid),
      ticketSignature: sig,
      markedNumbers: [],
      joinedAt: now as Timestamp,
      updatedAt: now as Timestamp,
    };
    batch.set(doc(playersRef, botDoc.userId), botDoc);
  }
  batch.update(roomRef, {
    playerCount: Math.min(200, existingDocs.length + toAdd),
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${ROOMS_COLLECTION}/${code}/${PLAYERS_SUBCOLLECTION}`);
  }

  return getRoomFirestore(code, uid);
}

export async function kickPlayerFirestore(
  rawCode: string,
  targetUserId: string
): Promise<void> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return;
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) return;

  const uid = sanitizeId(fbUser.uid);
  const targetId = sanitizeId(targetUserId);
  if (targetId === uid) return;

  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const targetRef = doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, targetId);

  try {
    await runTransaction(firestore, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) return;
      const roomData = roomSnap.data() as FirestoreRoomDoc;
      if (roomData.hostId !== uid) {
        throw new ServiceError('Chỉ chủ phòng mới có quyền mời người chơi ra.', 'FORBIDDEN', 403);
      }
      const targetSnap = await tx.get(targetRef);
      if (!targetSnap.exists()) return;
      tx.delete(targetRef);
      if (roomData.status !== 'finished' && roomData.playerCount > 0) {
        tx.update(roomRef, {
          playerCount: Math.max(0, roomData.playerCount - 1),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    handleFirestoreError(err, OperationType.DELETE, `${ROOMS_COLLECTION}/${code}/${PLAYERS_SUBCOLLECTION}/${targetId}`);
  }
}

export async function closeRoomFirestore(rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return;
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) return;

  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) return;
  const roomData = roomSnap.data() as FirestoreRoomDoc;
  if (roomData.hostId !== uid) {
    throw new ServiceError('Chỉ chủ phòng mới có quyền kết thúc phòng chơi.', 'FORBIDDEN', 403);
  }

  const [playersSnap, claimsSnap] = await Promise.all([
    getDocs(
      query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
    ),
    getDocs(
      query(collection(firestore, ROOMS_COLLECTION, code, CLAIMS_SUBCOLLECTION), limit(50))
    ),
  ]);
  try {
    const batch = writeBatch(firestore);
    for (const pDoc of playersSnap.docs) {
      batch.delete(pDoc.ref);
    }
    for (const cDoc of claimsSnap.docs) {
      batch.delete(cDoc.ref);
    }
    batch.delete(doc(firestore, ROOMS_COLLECTION, code, ROSTER_SUBCOLLECTION, ROSTER_DOC_ID));
    batch.delete(roomRef);
    await batch.commit();
    clearCachedRoomRoster(code);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${ROOMS_COLLECTION}/${code}`);
  }
}

export async function startMatchFirestore(rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return;
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) {
    throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
  }

  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) {
    throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
  }
  const roomData = roomSnap.data() as FirestoreRoomDoc;
  if (roomData.hostId !== uid) {
    throw new ServiceError('Chỉ chủ phòng mới có thể bắt đầu ván.', 'FORBIDDEN', 403);
  }

  const [playersSnap, claimsSnap] = await Promise.all([
    getDocs(
      query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
    ),
    getDocs(
      query(collection(firestore, ROOMS_COLLECTION, code, CLAIMS_SUBCOLLECTION), limit(50))
    ),
  ]);
  const existingDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);
  const seenSignatures = new Set<string>();
  const matchId = `match_${Date.now()}`;
  const now = serverTimestamp();

  const batch = writeBatch(firestore);
  // Xóa claims cũ nếu còn sót lại
  for (const cDoc of claimsSnap.docs) {
    batch.delete(cDoc.ref);
  }

  const rosterEntries: FirestoreRosterEntry[] = [];
  for (const p of existingDocs) {
    rosterEntries.push(toRosterEntry(p));
    const pRef = doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, p.userId);
    if (p.isHost) {
      if (
        p.isEliminated ||
        p.ticketCount !== 0 ||
        Boolean(p.ticketId) ||
        p.ticketCells.length !== 0 ||
        (p.markedNumbers?.length ?? 0) > 0
      ) {
        batch.update(pRef, {
          isEliminated: false,
          ticketCount: 0,
          ticketId: '',
          ticketSeed: 0,
          ticketCells: [],
          ticketSignature: '',
          markedNumbers: [],
          updatedAt: now,
        });
      }
      continue;
    }

    const hasValidTicket =
      Boolean(p.ticketId) &&
      Array.isArray(p.ticketCells) &&
      p.ticketCells.length === 81 &&
      Boolean(p.ticketSignature) &&
      !seenSignatures.has(p.ticketSignature);

    if (hasValidTicket) {
      seenSignatures.add(p.ticketSignature);
      if (p.isEliminated || (p.markedNumbers?.length ?? 0) > 0) {
        batch.update(pRef, {
          isEliminated: false,
          markedNumbers: [],
          updatedAt: now,
        });
      }
    } else {
      const ticket = generateUniqueTickets(1, seenSignatures, generateCryptoSeed())[0]!;
      const sig = getTicketSignature(ticket).slice(0, 300);
      seenSignatures.add(sig);
      batch.update(pRef, {
        isEliminated: false,
        ticketCount: 1,
        ticketId: ticket.id.slice(0, 64),
        ticketSeed: Math.round(ticket.seed),
        ticketCells: gridToFlatCells(ticket.grid),
        ticketSignature: sig,
        markedNumbers: [],
        updatedAt: now,
      });
    }
  }

  rosterEntries.sort((a, b) => {
    if (a.isHost && !b.isHost) return -1;
    if (!a.isHost && b.isHost) return 1;
    return 0;
  });

  const rosterPayload: FirestoreRosterDoc = {
    roomCode: code,
    matchId,
    playerCount: rosterEntries.length,
    players: rosterEntries,
    updatedAt: now as Timestamp,
  };

  batch.set(
    doc(firestore, ROOMS_COLLECTION, code, ROSTER_SUBCOLLECTION, ROSTER_DOC_ID),
    rosterPayload
  );

  batch.update(roomRef, {
    status: 'playing',
    matchId,
    startedAt: new Date().toISOString(),
    calledNumbers: [],
    eliminatedUserIds: [],
    roundSummary: null,
    playerCount: rosterEntries.length,
    updatedAt: now,
  });

  try {
    await batch.commit();
    saveCachedRoomRoster(
      code,
      matchId,
      rosterEntries.map(rosterEntryToRoomPlayer),
      rosterEntries.length
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${ROOMS_COLLECTION}/${code}`);
  }
}

async function applyHostCallNumber(
  rawCode: string,
  chosenNumber: number | null
): Promise<number> {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) {
    throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
  }
  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);

  const pickNextFromRoom = (roomData: FirestoreRoomDoc): number => {
    if (roomData.hostId !== uid) {
      throw new ServiceError('Chỉ chủ phòng mới có quyền hô số.', 'FORBIDDEN', 403);
    }
    if (roomData.status !== 'playing') {
      throw new ServiceError('Ván đấu chưa diễn ra hoặc đã dừng.', 'INVALID_STATE', 400);
    }
    const calledSet = new Set(roomData.calledNumbers ?? []);
    if (chosenNumber !== null) {
      if (!Number.isInteger(chosenNumber) || chosenNumber < 1 || chosenNumber > 90) {
        throw new ServiceError('Số được chọn phải từ 1 đến 90.', 'INVALID_NUMBER', 400);
      }
      if (calledSet.has(chosenNumber)) {
        throw new ServiceError(
          `Số ${chosenNumber} đã được chọn trước đó.`,
          'NUMBER_ALREADY_CALLED',
          409
        );
      }
      return chosenNumber;
    }
    const remaining: number[] = [];
    for (let n = 1; n <= 90; n++) {
      if (!calledSet.has(n)) remaining.push(n);
    }
    if (remaining.length === 0) {
      throw new ServiceError('Đã hô hết toàn bộ 90 số.', 'POOL_EXHAUSTED', 400);
    }
    return remaining[Math.floor(Math.random() * remaining.length)]!;
  };

  // Khi tắt Chế độ Bot, dùng transaction gọn trên 1 doc phòng (1 read + 1 write) để chống gọi trùng số
  if (!isBotModeEnabled()) {
    try {
      return await runTransaction(firestore, async (tx) => {
        const roomSnap = await tx.get(roomRef);
        if (!roomSnap.exists()) {
          throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
        }
        const roomData = roomSnap.data() as FirestoreRoomDoc;
        const nextNum = pickNextFromRoom(roomData);
        const updatedCalled = [...(roomData.calledNumbers ?? []), nextNum];
        tx.update(roomRef, {
          calledNumbers: updatedCalled,
          updatedAt: serverTimestamp(),
        });
        return nextNum;
      });
    } catch (err) {
      if (err instanceof ServiceError) throw err;
      handleFirestoreError(err, OperationType.UPDATE, `${ROOMS_COLLECTION}/${code}`);
    }
  }

  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) {
    throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
  }
  const roomData = roomSnap.data() as FirestoreRoomDoc;
  const nextNum = pickNextFromRoom(roomData);
  const playersSnap = await getDocs(
    query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
  );
  const playerDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);

  try {
    return await runTransaction(firestore, async (tx) => {
      const latestSnap = await tx.get(roomRef);
      if (!latestSnap.exists()) {
        throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
      }
      const latestRoom = latestSnap.data() as FirestoreRoomDoc;
      if (latestRoom.hostId !== uid) {
        throw new ServiceError('Chỉ chủ phòng mới có quyền hô số.', 'FORBIDDEN', 403);
      }
      if (latestRoom.status !== 'playing') {
        throw new ServiceError('Ván đấu chưa diễn ra hoặc đã dừng.', 'INVALID_STATE', 400);
      }

      const latestCalledSet = new Set(latestRoom.calledNumbers ?? []);
      let txNextNum = nextNum;
      if (chosenNumber !== null) {
        if (latestCalledSet.has(chosenNumber)) {
          throw new ServiceError(
            `Số ${chosenNumber} đã được chọn trước đó.`,
            'NUMBER_ALREADY_CALLED',
            409
          );
        }
        txNextNum = chosenNumber;
      } else if (latestCalledSet.has(txNextNum)) {
        const remaining: number[] = [];
        for (let n = 1; n <= 90; n++) {
          if (!latestCalledSet.has(n)) remaining.push(n);
        }
        if (remaining.length === 0) {
          throw new ServiceError('Đã hô hết toàn bộ 90 số.', 'POOL_EXHAUSTED', 400);
        }
        txNextNum = remaining[Math.floor(Math.random() * remaining.length)]!;
      }

      const txUpdatedCalled = [...(latestRoom.calledNumbers ?? []), txNextNum];
      const txUpdatePayload: Record<string, unknown> = {
        calledNumbers: txUpdatedCalled,
        updatedAt: serverTimestamp(),
      };

      const winners: RoundWinner[] = [];
      const winningTicketsByUser: Record<string, LotoTicket[]> = {};
      const eliminatedSet = new Set(latestRoom.eliminatedUserIds ?? []);
      const existingWinnerIds = new Set(
        (latestRoom.roundSummary?.matchId === (latestRoom.matchId || latestRoom.roundSummary?.matchId)
          ? latestRoom.roundSummary?.winners ?? []
          : []
        ).map((w) => w.userId)
      );
      for (const p of playerDocs) {
        if (
          !p.isBot ||
          p.isHost ||
          p.isEliminated ||
          eliminatedSet.has(p.userId) ||
          existingWinnerIds.has(p.userId)
        ) {
          continue;
        }
        const ticket = ticketFromPlayerDoc(p);
        if (!ticket) continue;
        const check = checkRowWin(ticket, txUpdatedCalled);
        if (check.hasWin) {
          const firstRowIdx = check.winningRows[0] ?? 0;
          const winningNumbers = (ticket.grid[firstRowIdx] ?? [])
            .filter((n): n is number => n !== null)
            .sort((a, b) => a - b);
          winners.push({
            userId: p.userId,
            displayName: p.displayName,
            avatarId: p.avatarId,
            ticketId: ticket.id,
            winningRows: check.winningRows,
            winningNumbers,
            coinsRewarded: 120,
          });
          winningTicketsByUser[p.userId] = [ticket];
        }
      }

      if (winners.length > 0) {
        const summary = mergeRoundSummaryWinners(
          { ...latestRoom, calledNumbers: txUpdatedCalled },
          winners,
          winningTicketsByUser
        );
        const maxWinners =
          typeof latestRoom.maxWinners === 'number' && latestRoom.maxWinners >= 1
            ? latestRoom.maxWinners
            : 200;
        txUpdatePayload.roundSummary = toFirestoreRoundSummary(summary);
        if (summary.winners.length >= maxWinners) {
          txUpdatePayload.status = 'finished';
        }
      }

      tx.update(roomRef, txUpdatePayload);
      return txNextNum;
    });
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    handleFirestoreError(err, OperationType.UPDATE, `${ROOMS_COLLECTION}/${code}`);
  }
}

export function callNumberFirestore(rawCode: string, number: number): Promise<number> {
  return applyHostCallNumber(rawCode, number);
}

export function callNextNumberFirestore(rawCode: string): Promise<number> {
  return applyHostCallNumber(rawCode, null);
}

export async function claimKinhFirestore(
  rawCode: string,
  user: User,
  ticketId: string
): Promise<ClaimKinhResult> {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) {
    throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
  }
  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const playerRef = doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, uid);
  const claimRef = doc(firestore, ROOMS_COLLECTION, code, CLAIMS_SUBCOLLECTION, uid);

  const [roomSnap, playerSnap, claimSnap] = await (async () => {
    try {
      return await Promise.all([getDoc(roomRef), getDoc(playerRef), getDoc(claimRef)]);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `${ROOMS_COLLECTION}/${code}/${CLAIMS_SUBCOLLECTION}/${uid}`);
    }
  })();

  if (!roomSnap.exists()) {
    throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
  }
  const roomData = roomSnap.data() as FirestoreRoomDoc;
  if (roomData.hostId === uid) {
    throw new ServiceError(
      'Chủ phòng chỉ điều phối và chọn số, không tham gia báo KINH.',
      'HOST_CANNOT_CLAIM_KINH',
      403
    );
  }
  if (roomData.status === 'finished') {
    const existingSummary = fromFirestoreRoundSummary(roomData.roundSummary) ?? undefined;
    return {
      valid: false,
      reason: 'Ván đấu đã kết thúc.',
      eliminated: false,
      summary: existingSummary,
    };
  }
  if (roomData.status !== 'playing' || !roomData.matchId) {
    throw new ServiceError('Ván đấu chưa bắt đầu hoặc đã kết thúc.', 'INVALID_STATE', 400);
  }
  const existingEliminated = Array.isArray(roomData.eliminatedUserIds)
    ? roomData.eliminatedUserIds
    : [];
  if (existingEliminated.includes(uid)) {
    throw new ServiceError('Bạn đã bị loại khỏi ván đấu này.', 'PLAYER_ELIMINATED', 403);
  }
  if (!playerSnap.exists()) {
    throw new ServiceError('Bạn chưa tham gia phòng này.', 'NOT_IN_ROOM', 403);
  }

  const existingSummary = fromFirestoreRoundSummary(roomData.roundSummary);
  if (
    existingSummary &&
    (!roomData.matchId ||
      !existingSummary.matchId ||
      existingSummary.matchId === roomData.matchId) &&
    existingSummary.winners.some((w) => w.userId === uid)
  ) {
    return {
      valid: true,
      eliminated: false,
      winners: existingSummary.winners,
      summary: existingSummary,
    };
  }

  // Nếu đã gửi claim cho ván hiện tại thì trả về trạng thái hiện tại, không gửi đè
  if (claimSnap.exists()) {
    const existingClaim = claimSnap.data() as FirestoreKinhClaimDoc;
    if (existingClaim.matchId === roomData.matchId) {
      if (existingClaim.status === 'pending') {
        return {
          valid: false,
          pending: true,
          reason: 'Đã gửi yêu cầu KINH, đang chờ chủ phòng xác nhận...',
          eliminated: false,
        };
      }
      if (existingClaim.status === 'approved' && existingSummary) {
        return {
          valid: true,
          eliminated: false,
          winners: existingSummary.winners,
          summary: existingSummary,
        };
      }
      return {
        valid: false,
        eliminated: existingClaim.status === 'eliminated',
        reason: existingClaim.reason || 'Yêu cầu KINH chưa hợp lệ.',
      };
    }
  }

  const playerData = playerSnap.data() as FirestorePlayerDoc;
  const authoritativeTicketId = playerData.ticketId || ticketId;
  if (!authoritativeTicketId) {
    throw new ServiceError('Không tìm thấy tờ Lô Tô hợp lệ.', 'TICKET_NOT_FOUND', 404);
  }

  const now = serverTimestamp();
  const payload: FirestoreKinhClaimDoc = {
    userId: uid,
    matchId: roomData.matchId.slice(0, 64),
    ticketId: authoritativeTicketId.slice(0, 64),
    displayName: clampString(user.displayName, 40, playerData.displayName),
    avatarId: sanitizeId(playerData.avatarId || 'hat').slice(0, 32),
    status: 'pending',
    createdAt: now as Timestamp,
    updatedAt: now as Timestamp,
  };

  try {
    await setDoc(claimRef, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${ROOMS_COLLECTION}/${code}/${CLAIMS_SUBCOLLECTION}/${uid}`);
  }

  return {
    valid: false,
    pending: true,
    eliminated: false,
    reason: 'Đã gửi báo KINH tới chủ phòng để xác nhận...',
  };
}

export function subscribeMyClaimFirestore(
  rawCode: string,
  uid: string,
  matchId: string,
  callbacks: {
    onResolved: (claim: FirestoreKinhClaimDoc) => void;
  }
): Unsubscribe {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  const safeUid = sanitizeId(uid);
  return onSnapshot(
    doc(firestore, ROOMS_COLLECTION, code, CLAIMS_SUBCOLLECTION, safeUid),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as FirestoreKinhClaimDoc;
      if (data.matchId !== matchId || data.status === 'pending') return;
      callbacks.onResolved(data);
    }
  );
}

export function subscribeRoomClaimsHostFirestore(
  rawCode: string,
  callbacks: {
    onPendingClaims: (claims: FirestoreKinhClaimDoc[]) => void;
    onError?: (err: Error) => void;
  }
): Unsubscribe {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  const claimsPath = `${ROOMS_COLLECTION}/${code}/${CLAIMS_SUBCOLLECTION}`;
  return onSnapshot(
    query(
      collection(firestore, ROOMS_COLLECTION, code, CLAIMS_SUBCOLLECTION),
      where('status', '==', 'pending'),
      limit(50)
    ),
    (snap) => {
      const pending = snap.docs
        .map((d) => d.data() as FirestoreKinhClaimDoc)
        .sort((a, b) => {
          const at = a.createdAt?.toMillis?.() ?? 0;
          const bt = b.createdAt?.toMillis?.() ?? 0;
          return at - bt;
        });
      callbacks.onPendingClaims(pending);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, claimsPath);
      } catch (wrapped) {
        callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function processKinhClaimAsHostFirestore(
  rawCode: string,
  claim: FirestoreKinhClaimDoc
): Promise<'approved' | 'rejected' | 'eliminated' | 'skipped'> {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) return 'skipped';
  const hostUid = sanitizeId(fbUser.uid);
  const targetUid = sanitizeId(claim.userId);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const claimRef = doc(firestore, ROOMS_COLLECTION, code, CLAIMS_SUBCOLLECTION, targetUid);
  const playerRef = doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, targetUid);

  try {
    return await runTransaction(firestore, async (tx) => {
      const [roomSnap, claimSnap, playerSnap] = await Promise.all([
        tx.get(roomRef),
        tx.get(claimRef),
        tx.get(playerRef),
      ]);
      if (!roomSnap.exists() || !claimSnap.exists()) return 'skipped';
      const roomData = roomSnap.data() as FirestoreRoomDoc;
      if (roomData.hostId !== hostUid) return 'skipped';
      const claimData = claimSnap.data() as FirestoreKinhClaimDoc;
      if (claimData.status !== 'pending') return 'skipped';

      const now = serverTimestamp();
      if (roomData.status !== 'playing' || !roomData.matchId || claimData.matchId !== roomData.matchId) {
        tx.update(claimRef, {
          status: 'rejected',
          reason: 'Ván đấu đã kết thúc hoặc chuyển sang ván mới.',
          updatedAt: now,
        });
        return 'rejected';
      }

      const existingEliminated = Array.isArray(roomData.eliminatedUserIds)
        ? roomData.eliminatedUserIds
        : [];
      if (existingEliminated.includes(targetUid)) {
        tx.update(claimRef, {
          status: 'eliminated',
          reason: 'Bạn đã bị loại khỏi ván đấu này.',
          updatedAt: now,
        });
        return 'eliminated';
      }

      if (!playerSnap.exists()) {
        tx.update(claimRef, {
          status: 'rejected',
          reason: 'Không tìm thấy hồ sơ người chơi trong phòng.',
          updatedAt: now,
        });
        return 'rejected';
      }

      const playerData = playerSnap.data() as FirestorePlayerDoc;
      const ticket = ticketFromPlayerDoc(playerData);
      if (!ticket) {
        tx.update(claimRef, {
          status: 'rejected',
          reason: 'Không tìm thấy tờ Lô Tô hợp lệ.',
          updatedAt: now,
        });
        return 'rejected';
      }

      const calledNumbers = Array.isArray(roomData.calledNumbers)
        ? roomData.calledNumbers
        : [];
      const check = checkRowWin(ticket, calledNumbers);
      if (!check.hasWin) {
        if (roomData.kickOnFalseKinh) {
          if (!existingEliminated.includes(targetUid)) {
            tx.update(roomRef, {
              eliminatedUserIds: [...existingEliminated, targetUid],
              updatedAt: now,
            });
          }
          tx.update(playerRef, {
            isEliminated: true,
            updatedAt: now,
          });
          tx.update(claimRef, {
            status: 'eliminated',
            reason: 'Chưa có hàng nào đủ 5 số đã được hô.',
            updatedAt: now,
          });
          return 'eliminated';
        }
        tx.update(claimRef, {
          status: 'rejected',
          reason: 'Chưa có hàng nào đủ 5 số đã được hô.',
          updatedAt: now,
        });
        return 'rejected';
      }

      const firstRowIdx = check.winningRows[0] ?? 0;
      const winningNumbers = (ticket.grid[firstRowIdx] ?? [])
        .filter((n): n is number => n !== null)
        .sort((a, b) => a - b);

      const winner: RoundWinner = {
        userId: targetUid,
        displayName: clampString(claimData.displayName, 40, playerData.displayName),
        avatarId: playerData.avatarId,
        ticketId: ticket.id,
        winningRows: check.winningRows,
        winningNumbers,
        coinsRewarded: 120,
      };

      const summary = mergeRoundSummaryWinners(
        { ...roomData, calledNumbers },
        [winner],
        { [targetUid]: [ticket] }
      );
      const maxWinners =
        typeof roomData.maxWinners === 'number' && roomData.maxWinners >= 1
          ? roomData.maxWinners
          : 200;
      const reachedLimit = summary.winners.length >= maxWinners;

      tx.update(
        roomRef,
        reachedLimit
          ? {
              status: 'finished',
              roundSummary: toFirestoreRoundSummary(summary),
              updatedAt: now,
            }
          : {
              roundSummary: toFirestoreRoundSummary(summary),
              updatedAt: now,
            }
      );
      tx.update(claimRef, {
        status: 'approved',
        updatedAt: now,
      });
      return 'approved';
    });
  } catch (err) {
    console.warn('Host kiểm tra claim KINH lỗi:', err);
    return 'skipped';
  }
}

export async function resetForNewRoundFirestore(rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) {
    throw new ServiceError('Vui lòng nhập tên hiển thị.', 'UNAUTHORIZED', 401);
  }
  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) {
    throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
  }
  const roomData = roomSnap.data() as FirestoreRoomDoc;
  if (roomData.hostId !== uid) {
    throw new ServiceError('Chỉ chủ phòng mới có thể tạo ván mới.', 'FORBIDDEN', 403);
  }

  const [playersSnap, claimsSnap] = await Promise.all([
    getDocs(
      query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
    ),
    getDocs(
      query(collection(firestore, ROOMS_COLLECTION, code, CLAIMS_SUBCOLLECTION), limit(50))
    ),
  ]);
  const existingDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);
  const usedSignatures = new Set<string>();
  const now = serverTimestamp();

  const batch = writeBatch(firestore);
  batch.delete(doc(firestore, ROOMS_COLLECTION, code, ROSTER_SUBCOLLECTION, ROSTER_DOC_ID));
  for (const cDoc of claimsSnap.docs) {
    batch.delete(cDoc.ref);
  }
  batch.update(roomRef, {
    status: 'waiting',
    calledNumbers: [],
    eliminatedUserIds: [],
    matchId: '',
    startedAt: '',
    roundSummary: null,
    playerCount: existingDocs.length,
    updatedAt: now,
  });

  for (const p of existingDocs) {
    const pRef = doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, p.userId);
    if (p.isHost) {
      batch.update(pRef, {
        isReady: true,
        isEliminated: false,
        ticketCount: 0,
        ticketId: '',
        ticketSeed: 0,
        ticketCells: [],
        ticketSignature: '',
        markedNumbers: [],
        updatedAt: now,
      });
    } else {
      const ticket = generateUniqueTickets(1, usedSignatures, generateCryptoSeed())[0]!;
      const sig = getTicketSignature(ticket).slice(0, 300);
      usedSignatures.add(sig);
      batch.update(pRef, {
        isReady: true,
        isEliminated: false,
        ticketCount: 1,
        ticketId: ticket.id.slice(0, 64),
        ticketSeed: Math.round(ticket.seed),
        ticketCells: gridToFlatCells(ticket.grid),
        ticketSignature: sig,
        markedNumbers: [],
        updatedAt: now,
      });
    }
  }

  try {
    await batch.commit();
    clearCachedRoomRoster(code);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${ROOMS_COLLECTION}/${code}`);
  }
}

export async function finalizeExhaustedRoundFirestore(rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  const fbUser = await ensureAnonymousAuth();
  if (!fbUser) return;
  const uid = sanitizeId(fbUser.uid);
  const roomRef = doc(firestore, ROOMS_COLLECTION, code);
  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) return;
  const roomData = roomSnap.data() as FirestoreRoomDoc;
  if (roomData.hostId !== uid || roomData.status !== 'playing') return;

  const existingSummary = fromFirestoreRoundSummary(roomData.roundSummary);
  const summary =
    existingSummary && existingSummary.winners.length > 0
      ? buildRoundSummaryForWinner(
          roomData,
          existingSummary.winners,
          existingSummary.winningTicketsByUser
        )
      : buildRoundSummaryForWinner(roomData, [], {});
  try {
    await updateDoc(roomRef, {
      status: 'finished',
      roundSummary: toFirestoreRoundSummary(summary),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${ROOMS_COLLECTION}/${code}`);
  }
}

/**
 * Lắng nghe siêu nhẹ: CHỈ theo dõi 1 document phòng (`rooms/{code}`) và 1 document của chính người chơi
 * (`players/{viewerId}`), tuyệt đối không lắng nghe toàn bộ subcollection 200 người chơi.
 */
export function subscribeRoomLiteFirestore(
  rawCode: string,
  viewerId: string | null,
  callbacks: {
    onUpdate: (update: FirestoreRoomLiteUpdate, roomData: FirestoreRoomDoc) => void;
    onRoomDeleted: () => void;
    onKicked: () => void;
    onError: (err: Error) => void;
  }
): Unsubscribe {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  const safeViewerId = viewerId ? sanitizeId(viewerId) : null;

  let latestRoom: FirestoreRoomDoc | null = null;
  let latestMyDoc: FirestorePlayerDoc | null = null;
  let hasRoomSnapshot = false;
  let hasMyPlayerSnapshot = !safeViewerId;
  let hadMyPlayerDoc = false;
  let kickedNotified = false;

  const emit = () => {
    if (!hasRoomSnapshot || !latestRoom) return;
    const myPlayer = latestMyDoc ? toRoomPlayer(latestMyDoc) : null;
    const myTicket =
      latestMyDoc && !latestMyDoc.isHost ? ticketFromPlayerDoc(latestMyDoc) : null;
    const calledNumbers = Array.isArray(latestRoom.calledNumbers)
      ? latestRoom.calledNumbers
      : [];

    callbacks.onUpdate(
      {
        room: toRoomSummary(latestRoom),
        kickOnFalseKinh: latestRoom.kickOnFalseKinh,
        calledNumbers: [...calledNumbers],
        eliminatedUserIds: Array.isArray(latestRoom.eliminatedUserIds)
          ? latestRoom.eliminatedUserIds
          : [],
        matchId: latestRoom.matchId || null,
        startedAt: latestRoom.startedAt || null,
        roundSummary: fromFirestoreRoundSummary(latestRoom.roundSummary),
        myPlayer,
        myTicket,
        myMarkedNumbers:
          latestMyDoc && !latestMyDoc.isHost ? latestMyDoc.markedNumbers ?? [] : [],
        hasMyPlayerSnapshot,
      },
      latestRoom
    );
  };

  const roomPath = `${ROOMS_COLLECTION}/${code}`;
  const unsubRoom = onSnapshot(
    doc(firestore, ROOMS_COLLECTION, code),
    (snap) => {
      if (!snap.exists()) {
        if (hasRoomSnapshot) {
          callbacks.onRoomDeleted();
        }
        return;
      }
      hasRoomSnapshot = true;
      latestRoom = snap.data() as FirestoreRoomDoc;
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, roomPath);
      } catch (wrapped) {
        callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  let unsubMe: Unsubscribe | null = null;
  if (safeViewerId) {
    const myPath = `${roomPath}/${PLAYERS_SUBCOLLECTION}/${safeViewerId}`;
    unsubMe = onSnapshot(
      doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, safeViewerId),
      (snap) => {
        hasMyPlayerSnapshot = true;
        if (!snap.exists()) {
          latestMyDoc = null;
          if (
            hadMyPlayerDoc &&
            !kickedNotified &&
            latestRoom &&
            latestRoom.status !== 'finished'
          ) {
            kickedNotified = true;
            callbacks.onKicked();
            return;
          }
          emit();
          return;
        }
        hadMyPlayerDoc = true;
        latestMyDoc = snap.data() as FirestorePlayerDoc;
        emit();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, myPath);
        } catch (wrapped) {
          callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );
  }

  return () => {
    unsubRoom();
    if (unsubMe) unsubMe();
  };
}

export function subscribeRoomFirestore(
  rawCode: string,
  viewerId: string | null,
  callbacks: {
    onRoomDetail: (detail: RoomDetail, roomData: FirestoreRoomDoc) => void;
    onRoomDeleted: () => void;
    onError: (err: Error) => void;
  }
): Unsubscribe {
  const code = normalizeCode(rawCode);
  const firestore = requireDb();
  let latestRoom: FirestoreRoomDoc | null = null;
  let latestPlayers: FirestorePlayerDoc[] = [];
  let hasRoomSnapshot = false;
  let hasPlayersSnapshot = false;

  const emit = () => {
    if (!hasRoomSnapshot || !latestRoom || !hasPlayersSnapshot) return;
    callbacks.onRoomDetail(
      buildDetailFromDocs(latestRoom, latestPlayers, viewerId),
      latestRoom
    );
  };

  const roomPath = `${ROOMS_COLLECTION}/${code}`;
  const unsubRoom = onSnapshot(
    doc(firestore, ROOMS_COLLECTION, code),
    (snap) => {
      if (!snap.exists()) {
        if (hasRoomSnapshot) {
          callbacks.onRoomDeleted();
        }
        return;
      }
      hasRoomSnapshot = true;
      latestRoom = snap.data() as FirestoreRoomDoc;
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, roomPath);
      } catch (wrapped) {
        callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const playersPath = `${roomPath}/${PLAYERS_SUBCOLLECTION}`;
  const unsubPlayers = onSnapshot(
    query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200)),
    (snap) => {
      hasPlayersSnapshot = true;
      latestPlayers = snap.docs.map((d) => d.data() as FirestorePlayerDoc);
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, playersPath);
      } catch (wrapped) {
        callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    unsubRoom();
    unsubPlayers();
  };
}

export async function roomExistsInFirestore(rawCode: string): Promise<boolean> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code) || !db) return false;
  try {
    const snap = await getDoc(doc(db, ROOMS_COLLECTION, code));
    return snap.exists();
  } catch {
    return false;
  }
}

export type { FirestoreRoomDoc };
