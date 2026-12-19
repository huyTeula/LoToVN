import type {
  AuthResponse,
  GuestLoginRequest,
  LoginRequest,
  RegisterRequest,
  User,
} from '../types';
import { USE_MOCK, ServiceError, apiRequest } from './apiClient';
import { ensureAnonymousAuth, isFirebaseConfigured } from './firebase';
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
    const fbUser = isFirebaseConfigured ? await ensureAnonymousAuth() : null;
    const guest: User = {
      id: fbUser ? fbUser.uid : `guest_${Date.now()}`,
      email: '',
      displayName: name,
      avatarId: 'hat',
      role: 'Player',
      status: 'Active',
      virtualCoins: 0,
      joinedAt: new Date().toISOString(),
      isGuest: true,
    };
    db.currentUserId = null;
    db.guestUser = guest;
    saveMockDb(db);
    return { user: guest };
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
