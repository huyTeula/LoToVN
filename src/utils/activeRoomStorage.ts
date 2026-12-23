import type { LotoTicket, MarkMode, RoomStatus } from '../types';

const ACTIVE_ROOM_STORAGE_KEY = 'loto_pho_hoi_active_room_v1';
const EXPLICIT_LEAVE_SESSION_KEY = 'loto_pho_hoi_explicit_leave_room';

export interface ActiveRoomSession {
  userId: string;
  roomCode: string;
  matchId: string | null;
  roomStatus: RoomStatus;
  selectedTicket: LotoTicket | null;
  candidateTickets: LotoTicket[];
  markMode: MarkMode;
  markedNumbers: number[];
  updatedAt: string;
}

/**
 * Đọc phiên phòng chơi đang lưu trong localStorage (chỉ lưu duy nhất 1 người chơi).
 */
export function readActiveRoomSession(): ActiveRoomSession | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_ROOM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveRoomSession>;
    if (!parsed || typeof parsed.userId !== 'string' || typeof parsed.roomCode !== 'string') {
      return null;
    }
    return {
      userId: parsed.userId,
      roomCode: parsed.roomCode.toUpperCase(),
      matchId: parsed.matchId ?? null,
      roomStatus: parsed.roomStatus ?? 'waiting',
      selectedTicket: parsed.selectedTicket ?? null,
      candidateTickets: Array.isArray(parsed.candidateTickets) ? parsed.candidateTickets : [],
      markMode: parsed.markMode === 'manual' ? 'manual' : 'auto',
      markedNumbers: Array.isArray(parsed.markedNumbers)
        ? parsed.markedNumbers.filter((n): n is number => typeof n === 'number')
        : [],
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/**
 * Lấy dữ liệu phiên phòng của đúng người chơi hiện tại.
 * Nếu localStorage đang giữ phiên của tài khoản khác thì xóa bỏ để chỉ giữ 1 người chơi duy nhất.
 */
export function readActiveRoomSessionForUser(userId: string): ActiveRoomSession | null {
  const session = readActiveRoomSession();
  if (!session) return null;
  if (session.userId !== userId) {
    clearActiveRoomSession();
    return null;
  }
  return session;
}

/**
 * Ghi đè lưu duy nhất thông tin phòng chơi của 1 player đang hoạt động vào localStorage.
 */
export function saveActiveRoomSession(
  session: Omit<ActiveRoomSession, 'updatedAt'>
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload: ActiveRoomSession = {
      ...session,
      roomCode: session.roomCode.toUpperCase(),
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(ACTIVE_ROOM_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Bỏ qua lỗi quota của trình duyệt
  }
}

/**
 * Xóa ngay dữ liệu phòng chơi khỏi localStorage (khi host kết thúc phòng/ván hoặc đăng xuất).
 */
export function clearActiveRoomSession(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(ACTIVE_ROOM_STORAGE_KEY);
  } catch {
    // Bỏ qua lỗi storage
  }
}

/**
 * Đánh dấu người chơi chủ động nhấn nút Rời phòng trong tab hiện tại (sessionStorage tự mất khi tắt trình duyệt).
 */
export function markExplicitRoomLeave(roomCode: string): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(EXPLICIT_LEAVE_SESSION_KEY, roomCode.toUpperCase());
  } catch {
    // Bỏ qua
  }
}

export function hasExplicitRoomLeave(roomCode: string): boolean {
  if (typeof window === 'undefined' || !window.sessionStorage) return false;
  try {
    return (
      window.sessionStorage.getItem(EXPLICIT_LEAVE_SESSION_KEY) ===
      roomCode.toUpperCase()
    );
  } catch {
    return false;
  }
}

export function clearExplicitRoomLeave(): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(EXPLICIT_LEAVE_SESSION_KEY);
  } catch {
    // Bỏ qua
  }
}

const ROSTER_CACHE_STORAGE_KEY = 'loto_pho_hoi_roster_cache_v1';

export interface CachedRoomRoster {
  roomCode: string;
  matchId: string;
  playerCount: number;
  players: import('../types').RoomPlayer[];
  savedAt: string;
}

export function readCachedRoomRoster(
  roomCode: string,
  matchId: string | null | undefined
): CachedRoomRoster | null {
  if (!matchId || typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(ROSTER_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedRoomRoster>;
    if (
      !parsed ||
      parsed.roomCode !== roomCode.toUpperCase() ||
      parsed.matchId !== matchId ||
      !Array.isArray(parsed.players)
    ) {
      return null;
    }
    return {
      roomCode: parsed.roomCode,
      matchId: parsed.matchId,
      playerCount:
        typeof parsed.playerCount === 'number'
          ? parsed.playerCount
          : parsed.players.length,
      players: parsed.players,
      savedAt: parsed.savedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveCachedRoomRoster(
  roomCode: string,
  matchId: string,
  players: import('../types').RoomPlayer[],
  playerCount: number
): void {
  if (!matchId || typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload: CachedRoomRoster = {
      roomCode: roomCode.toUpperCase(),
      matchId,
      playerCount,
      players,
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(ROSTER_CACHE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Bỏ qua lỗi quota của trình duyệt
  }
}

export function clearCachedRoomRoster(roomCode?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!roomCode) {
      window.localStorage.removeItem(ROSTER_CACHE_STORAGE_KEY);
      return;
    }
    const raw = window.localStorage.getItem(ROSTER_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<CachedRoomRoster>;
    if (parsed?.roomCode === roomCode.toUpperCase()) {
      window.localStorage.removeItem(ROSTER_CACHE_STORAGE_KEY);
    }
  } catch {
    // Bỏ qua lỗi storage
  }
}
