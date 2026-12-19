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
  OperationType,
  db,
  ensureAnonymousAuth,
  handleFirestoreError,
  sha256Hex,
} from './firebase';

const ROOMS_COLLECTION = 'rooms';
const PLAYERS_SUBCOLLECTION = 'players';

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

function buildDetailFromDocs(
  room: FirestoreRoomDoc,
  playerDocs: FirestorePlayerDoc[],
  viewerId: string | null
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
    room: toRoomSummary(room, playerDocs.length),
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

export async function listPublicRoomsFirestore(): Promise<RoomSummary[]> {
  const firestore = requireDb();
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

export async function getRoomFirestore(
  rawCode: string,
  viewerId: string | null
): Promise<RoomDetail | null> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return null;
  const firestore = requireDb();
  const roomPath = `${ROOMS_COLLECTION}/${code}`;
  let roomData: FirestoreRoomDoc;
  try {
    const roomSnap = await getDoc(doc(firestore, ROOMS_COLLECTION, code));
    if (!roomSnap.exists()) return null;
    roomData = roomSnap.data() as FirestoreRoomDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, roomPath);
  }

  const playersPath = `${roomPath}/${PLAYERS_SUBCOLLECTION}`;
  try {
    const playersSnap = await getDocs(
      query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
    );
    const playerDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);
    return buildDetailFromDocs(roomData, playerDocs, viewerId);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, playersPath);
  }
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

  const roomSnap = await (async () => {
    try {
      return await getDoc(doc(firestore, ROOMS_COLLECTION, code));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, roomPath);
    }
  })();

  if (!roomSnap.exists()) return null;
  const roomData = roomSnap.data() as FirestoreRoomDoc;

  const playersRef = collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION);
  const playersSnap = await (async () => {
    try {
      return await getDocs(query(playersRef, limit(200)));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `${roomPath}/${PLAYERS_SUBCOLLECTION}`);
    }
  })();

  const existingDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);
  const existingMe = existingDocs.find((p) => p.userId === uid) ?? null;

  if (existingMe) {
    return buildDetailFromDocs(roomData, existingDocs, uid);
  }

  if (roomData.hasPassword && roomData.passwordHash) {
    const providedHash = await sha256Hex(password ?? '');
    if (providedHash !== roomData.passwordHash) {
      throw new ServiceError('Mật khẩu phòng không đúng.', 'INVALID_ROOM_PASSWORD', 403);
    }
  }

  if (existingDocs.length >= roomData.maxPlayers) {
    throw new ServiceError('Phòng đã đầy người chơi.', 'ROOM_FULL', 409);
  }

  const isHost = roomData.hostId === uid;
  const usedSignatures = collectSignaturesFromPlayers(existingDocs, uid);
  const ticket = isHost ? null : generateUniqueTickets(1, usedSignatures)[0] ?? null;

  const now = serverTimestamp();
  const newPlayerPayload: FirestorePlayerDoc = {
    userId: uid,
    displayName: clampString(user.displayName, 40, 'Người chơi'),
    avatarId: sanitizeId(user.avatarId || 'hat').slice(0, 32),
    isHost,
    isReady: true,
    isBot: false,
    isEliminated: !isHost && roomData.eliminatedUserIds.includes(uid),
    ticketCount: isHost ? 0 : ticket ? 1 : 0,
    markMode: 'auto',
    virtualCoins: Math.max(0, Math.min(10_000_000, Math.round(user.virtualCoins || 0))),
    ticketId: ticket ? ticket.id.slice(0, 64) : '',
    ticketSeed: ticket ? Math.round(ticket.seed) : 0,
    ticketCells: ticket ? gridToFlatCells(ticket.grid) : [],
    ticketSignature: ticket ? getTicketSignature(ticket).slice(0, 300) : '',
    markedNumbers: [],
    joinedAt: now as Timestamp,
    updatedAt: now as Timestamp,
  };

  try {
    const batch = writeBatch(firestore);
    batch.set(doc(playersRef, uid), newPlayerPayload);
    if (roomData.status !== 'finished') {
      batch.update(doc(firestore, ROOMS_COLLECTION, code), {
        playerCount: Math.min(200, roomData.playerCount + 1),
        updatedAt: now,
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${roomPath}/${PLAYERS_SUBCOLLECTION}/${uid}`);
  }

  const nextPlayers = [...existingDocs, { ...newPlayerPayload, joinedAt: null, updatedAt: null }];
  return buildDetailFromDocs(
    { ...roomData, playerCount: nextPlayers.length },
    nextPlayers,
    uid
  );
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
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) return;
      const roomData = roomSnap.data() as FirestoreRoomDoc;
      const playerSnap = await tx.get(playerRef);
      if (!playerSnap.exists()) return;

      tx.delete(playerRef);
      if (roomData.status !== 'finished' && roomData.playerCount > 0) {
        tx.update(roomRef, {
          playerCount: Math.max(0, roomData.playerCount - 1),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${ROOMS_COLLECTION}/${code}/${PLAYERS_SUBCOLLECTION}/${uid}`);
  }
}

export async function updatePlayerSetupFirestore(
  rawCode: string,
  markMode: MarkMode
): Promise<RoomDetail | null> {
  const code = normalizeCode(rawCode);
  if (isRoomCodeInvalidError(code)) return null;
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
  return getRoomFirestore(code, uid);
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

  const playersSnap = await getDocs(
    query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
  );
  try {
    const batch = writeBatch(firestore);
    for (const pDoc of playersSnap.docs) {
      batch.delete(pDoc.ref);
    }
    batch.delete(roomRef);
    await batch.commit();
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

  const playersSnap = await getDocs(
    query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
  );
  const existingDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);
  const usedSignatures = collectSignaturesFromPlayers(existingDocs);
  const now = serverTimestamp();

  const batch = writeBatch(firestore);
  batch.update(roomRef, {
    status: 'playing',
    matchId: `match_${Date.now()}`,
    startedAt: new Date().toISOString(),
    calledNumbers: [],
    eliminatedUserIds: [],
    roundSummary: null,
    playerCount: existingDocs.length,
    updatedAt: now,
  });

  for (const p of existingDocs) {
    const pRef = doc(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION, p.userId);
    if (p.isHost) {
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
    } else if (!p.ticketId || p.ticketCells.length !== 81) {
      const ticket = generateUniqueTickets(1, usedSignatures)[0]!;
      const sig = getTicketSignature(ticket).slice(0, 300);
      usedSignatures.add(sig);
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
    } else {
      batch.update(pRef, {
        isEliminated: false,
        markedNumbers: [],
        updatedAt: now,
      });
    }
  }

  try {
    await batch.commit();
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
  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) {
    throw new ServiceError('Không tìm thấy phòng.', 'ROOM_NOT_FOUND', 404);
  }
  const roomData = roomSnap.data() as FirestoreRoomDoc;
  if (roomData.hostId !== uid) {
    throw new ServiceError('Chỉ chủ phòng mới có quyền hô số.', 'FORBIDDEN', 403);
  }
  if (roomData.status !== 'playing') {
    throw new ServiceError('Ván đấu chưa diễn ra hoặc đã dừng.', 'INVALID_STATE', 400);
  }

  const calledSet = new Set(roomData.calledNumbers ?? []);
  let nextNum: number;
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
    nextNum = chosenNumber;
  } else {
    const remaining: number[] = [];
    for (let n = 1; n <= 90; n++) {
      if (!calledSet.has(n)) remaining.push(n);
    }
    if (remaining.length === 0) {
      throw new ServiceError('Đã hô hết toàn bộ 90 số.', 'POOL_EXHAUSTED', 400);
    }
    nextNum = remaining[Math.floor(Math.random() * remaining.length)]!;
  }

  const updatedCalled = [...(roomData.calledNumbers ?? []), nextNum];
  const updatePayload: Record<string, unknown> = {
    calledNumbers: updatedCalled,
    updatedAt: serverTimestamp(),
  };

  if (isBotModeEnabled()) {
    const playersSnap = await getDocs(
      query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
    );
    const playerDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);
    const winners: RoundWinner[] = [];
    const winningTicketsByUser: Record<string, LotoTicket[]> = {};
    for (const p of playerDocs) {
      if (!p.isBot || p.isHost || p.isEliminated) continue;
      const ticket = ticketFromPlayerDoc(p);
      if (!ticket) continue;
      const check = checkRowWin(ticket, updatedCalled);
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
      const summary = buildRoundSummaryForWinner(
        { ...roomData, calledNumbers: updatedCalled },
        winners,
        winningTicketsByUser
      );
      updatePayload.status = 'finished';
      updatePayload.roundSummary = toFirestoreRoundSummary(summary);
    }
  }

  try {
    await updateDoc(roomRef, updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${ROOMS_COLLECTION}/${code}`);
  }
  return nextNum;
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

  const [roomSnap, playerSnap] = await Promise.all([getDoc(roomRef), getDoc(playerRef)]);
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
  if (roomData.status !== 'playing') {
    throw new ServiceError('Ván đấu chưa bắt đầu hoặc đã kết thúc.', 'INVALID_STATE', 400);
  }
  if (roomData.eliminatedUserIds.includes(uid)) {
    throw new ServiceError('Bạn đã bị loại khỏi ván đấu này.', 'PLAYER_ELIMINATED', 403);
  }
  if (!playerSnap.exists()) {
    throw new ServiceError('Bạn chưa tham gia phòng này.', 'NOT_IN_ROOM', 403);
  }
  const playerData = playerSnap.data() as FirestorePlayerDoc;
  const ticket = ticketFromPlayerDoc(playerData);
  if (!ticket || (ticketId && ticket.id !== ticketId)) {
    throw new ServiceError('Không tìm thấy tờ Lô Tô hợp lệ.', 'TICKET_NOT_FOUND', 404);
  }

  const check = checkRowWin(ticket, roomData.calledNumbers ?? []);
  if (!check.hasWin) {
    let eliminated = false;
    if (roomData.kickOnFalseKinh) {
      eliminated = true;
      const nextEliminated = roomData.eliminatedUserIds.includes(uid)
        ? roomData.eliminatedUserIds
        : [...roomData.eliminatedUserIds, uid];
      const batch = writeBatch(firestore);
      batch.update(roomRef, {
        eliminatedUserIds: nextEliminated,
        updatedAt: serverTimestamp(),
      });
      batch.update(playerRef, {
        isEliminated: true,
        updatedAt: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `${ROOMS_COLLECTION}/${code}`);
      }
    }
    return {
      valid: false,
      reason: 'Chưa có hàng nào đủ 5 số đã được hô.',
      eliminated,
    };
  }

  const firstRowIdx = check.winningRows[0] ?? 0;
  const winningNumbers = (ticket.grid[firstRowIdx] ?? [])
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b);

  const winner: RoundWinner = {
    userId: uid,
    displayName: clampString(user.displayName, 40, playerData.displayName),
    avatarId: playerData.avatarId,
    ticketId: ticket.id,
    winningRows: check.winningRows,
    winningNumbers,
    coinsRewarded: 120,
  };

  const summary = buildRoundSummaryForWinner(roomData, [winner], {
    [uid]: [ticket],
  });

  try {
    await updateDoc(roomRef, {
      status: 'finished',
      roundSummary: toFirestoreRoundSummary(summary),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${ROOMS_COLLECTION}/${code}`);
  }

  return {
    valid: true,
    eliminated: false,
    winners: summary.winners,
  };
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

  const playersSnap = await getDocs(
    query(collection(firestore, ROOMS_COLLECTION, code, PLAYERS_SUBCOLLECTION), limit(200))
  );
  const existingDocs = playersSnap.docs.map((d) => d.data() as FirestorePlayerDoc);
  const usedSignatures = new Set<string>();
  const now = serverTimestamp();

  const batch = writeBatch(firestore);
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
      const ticket = generateUniqueTickets(1, usedSignatures)[0]!;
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

  const summary = buildRoundSummaryForWinner(roomData, [], {});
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
