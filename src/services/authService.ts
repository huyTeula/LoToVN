import type {
  AuthResponse,
  GuestLoginRequest,
  LoginRequest,
  RegisterRequest,
  User,
} from '../types';
import { readActiveRoomSessionForUser } from '../utils/activeRoomStorage';
import { USE_MOCK, ServiceError, apiRequest } from './apiClient';
import { ensureAnonymousAuth, isFirebaseConfigured } from './firebase';
import { syncPlayerDisplayNameFirestore } from './firebaseRoomStore';
import {
  getActiveMockUser,
  getMockDb,
  saveMockDb,
  toPublicUser,
  type MockUserRecord,
} from './mockDatabase';

export interface IAuthService {
  getCurrentUser(): Promise<User | null>;
  login(req: LoginRequest): Promise<AuthResponse>;
  register(req: RegisterRequest): Promise<AuthResponse>;
  loginAsGuest(req: GuestLoginRequest): Promise<AuthResponse>;
  updateDisplayName(newDisplayName: string, currentRoomCode?: string | null): Promise<User>;
  logout(): Promise<void>;
}

class RealAuthService implements IAuthService {
  async getCurrentUser(): Promise<User | null> {
    try {
      const res = await apiRequest<AuthResponse>('/api/auth/me');
      return res.user;
    } catch (err) {
      if (err instanceof ServiceError && err.status === 401) {
        return null;
      }
      throw err;
    }
  }

  login(req: LoginRequest): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  register(req: RegisterRequest): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  loginAsGuest(req: GuestLoginRequest): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  updateDisplayName(newDisplayName: string, currentRoomCode?: string | null): Promise<User> {
    return apiRequest<User>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ displayName: newDisplayName, currentRoomCode }),
    });
  }

  logout(): Promise<void> {
    return apiRequest<void>('/api/auth/logout', { method: 'POST' });
  }
}

class MockAuthService implements IAuthService {
  async getCurrentUser(): Promise<User | null> {
    const db = getMockDb();
    const active = getActiveMockUser(db);
    if (!active) return null;
    if (isFirebaseConfigured && active.isGuest) {
      const fbUser = await ensureAnonymousAuth();
      if (fbUser && active.id !== fbUser.uid) {
        const synced: User = { ...active, id: fbUser.uid };
        db.guestUser = synced;
        saveMockDb(db);
        return synced;
      }
    }
    return active;
  }

  async login(req: LoginRequest): Promise<AuthResponse> {
    const db = getMockDb();
    const email = req.email.trim().toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user || user.password !== req.password) {
      throw new ServiceError('Email hoặc mật khẩu không chính xác.', 'INVALID_CREDENTIALS', 401);
    }
    if (user.status === 'Locked') {
      throw new ServiceError('Tài khoản này đang bị tạm khóa.', 'ACCOUNT_LOCKED', 403);
    }
    db.currentUserId = user.id;
    db.guestUser = null;
    saveMockDb(db);
    return { user: toPublicUser(user) };
  }

  async register(req: RegisterRequest): Promise<AuthResponse> {
    const db = getMockDb();
    const email = req.email.trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      throw new ServiceError('Email này đã được sử dụng.', 'EMAIL_EXISTS', 409);
    }
    const newUser: MockUserRecord = {
      id: `usr_${Date.now()}`,
      email,
      password: req.password,
      displayName: req.displayName.trim(),
      avatarId: 'lantern',
      role: 'Player',
      status: 'Active',
      virtualCoins: 500, // Xu ảo tặng miễn phí khi đăng ký
      joinedAt: new Date().toISOString(),
      lastDailyClaimAt: null,
      gamesPlayed: 0,
      gamesWon: 0,
      dailyWins: 0,
      weeklyWins: 0,
      monthlyWins: 0,
    };
    db.users.push(newUser);
    db.currentUserId = newUser.id;
    db.guestUser = null;
    saveMockDb(db);
    return { user: toPublicUser(newUser) };
  }

  async loginAsGuest(req: GuestLoginRequest): Promise<AuthResponse> {
    const db = getMockDb();
    const name = req.displayName.trim();
    if (name.length < 2) {
      throw new ServiceError('Tên hiển thị cần ít nhất 2 ký tự.', 'INVALID_NAME', 400);
    }
    if (name.length > 40) {
      throw new ServiceError('Tên hiển thị tối đa 40 ký tự.', 'INVALID_NAME', 400);
    }
    const fbUser = isFirebaseConfigured ? await ensureAnonymousAuth() : null;
    const stableId = fbUser ? fbUser.uid : db.guestUser?.id ?? `guest_${Date.now()}`;
    const guest: User = {
      id: stableId,
      email: '',
      displayName: name,
      avatarId: db.guestUser?.avatarId ?? 'hat',
      role: 'Player',
      status: 'Active',
      virtualCoins: 0,
      joinedAt: db.guestUser?.joinedAt ?? new Date().toISOString(),
      isGuest: true,
    };
    db.currentUserId = null;
    db.guestUser = guest;
    saveMockDb(db);
    return { user: guest };
  }

  async updateDisplayName(
    newDisplayName: string,
    currentRoomCode?: string | null
  ): Promise<User> {
    const db = getMockDb();
    const active = getActiveMockUser(db);
    if (!active) {
      throw new ServiceError('Vui lòng nhập tên hiển thị trước.', 'UNAUTHORIZED', 401);
    }
    const trimmed = newDisplayName.trim();
    if (trimmed.length < 2) {
      throw new ServiceError('Tên hiển thị cần ít nhất 2 ký tự.', 'INVALID_NAME', 400);
    }
    if (trimmed.length > 40) {
      throw new ServiceError('Tên hiển thị tối đa 40 ký tự.', 'INVALID_NAME', 400);
    }

    const effectiveId =
      isFirebaseConfigured && active.isGuest
        ? (await ensureAnonymousAuth())?.uid ?? active.id
        : active.id;

    // Thu thập các mã phòng người chơi đang liên quan (từ route hiện tại và phiên lưu cục bộ)
    const candidateCodes = new Set<string>();
    if (currentRoomCode && currentRoomCode.trim()) {
      candidateCodes.add(currentRoomCode.trim().toUpperCase());
    }
    const savedSession =
      readActiveRoomSessionForUser(effectiveId) ?? readActiveRoomSessionForUser(active.id);
    if (savedSession?.roomCode) {
      candidateCodes.add(savedSession.roomCode.toUpperCase());
    }

    // Kiểm tra các phòng local mà người chơi vẫn đang có mặt: chặn đổi tên nếu đang trong ván chơi
    const localRoomsForUser = db.rooms.filter((r) =>
      r.players.some((p) => p.userId === active.id || p.userId === effectiveId)
    );
    for (const room of localRoomsForUser) {
      if (room.summary.status === 'playing') {
        throw new ServiceError(
          'Không thể đổi tên khi ván đấu đang diễn ra. Hãy rời phòng hoặc chờ kết thúc ván.',
          'CANNOT_RENAME_WHILE_PLAYING',
          409
        );
      }
    }

    // Đồng bộ tên mới lên Firestore cho các phòng không phải bot-host
    if (isFirebaseConfigured && candidateCodes.size > 0) {
      for (const code of candidateCodes) {
        const localRoom = db.rooms.find((r) => r.summary.code.toUpperCase() === code);
        const isLocalBot = Boolean(localRoom && localRoom.summary.hostId.startsWith('bot_'));
        if (!isLocalBot) {
          await syncPlayerDisplayNameFirestore(code, trimmed);
        }
      }
    }

    // Cập nhật tên hiển thị trong tất cả các phòng đang chờ local (GIỮ NGUYÊN hostId!)
    for (const room of localRoomsForUser) {
      if (room.summary.status === 'waiting') {
        const isHost =
          room.summary.hostId === active.id || room.summary.hostId === effectiveId;
        if (isHost && room.summary.hostName !== trimmed) {
          room.summary.hostName = trimmed;
        }
        const player = room.players.find(
          (p) => p.userId === active.id || p.userId === effectiveId
        );
        if (player && player.displayName !== trimmed) {
          player.displayName = trimmed;
        }
      }
    }

    // Cập nhật tên hiển thị của user mà KHÔNG BAO GIỜ thay đổi user.id
    let updatedUser: User;
    if (active.isGuest) {
      updatedUser = { ...active, id: effectiveId, displayName: trimmed };
      db.guestUser = updatedUser;
    } else {
      const record = db.users.find((u) => u.id === active.id);
      if (!record) {
        throw new ServiceError('Không tìm thấy tài khoản.', 'NOT_FOUND', 404);
      }
      record.displayName = trimmed;
      updatedUser = toPublicUser(record);
    }

    saveMockDb(db);
    return updatedUser;
  }

  async logout(): Promise<void> {
    const db = getMockDb();
    db.currentUserId = null;
    db.guestUser = null;
    saveMockDb(db);
  }
}

export const authService: IAuthService = USE_MOCK
  ? new MockAuthService()
  : new RealAuthService();
