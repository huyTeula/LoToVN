import type {
  CreateReportRequest,
  DailyRewardResponse,
  UpdateProfileRequest,
  User,
  UserProfileResponse,
} from '../types';
import { USE_MOCK, ServiceError, apiRequest } from './apiClient';
import {
  getActiveMockUser,
  getMockDb,
  saveMockDb,
  toPublicUser,
} from './mockDatabase';

export interface IProfileService {
  getMyProfile(): Promise<UserProfileResponse>;
  updateProfile(req: UpdateProfileRequest): Promise<User>;
  claimDailyCoins(): Promise<DailyRewardResponse>;
  submitReport(req: CreateReportRequest): Promise<void>;
}

class RealProfileService implements IProfileService {
  getMyProfile(): Promise<UserProfileResponse> {
    return apiRequest<UserProfileResponse>('/api/profile');
  }

  updateProfile(req: UpdateProfileRequest): Promise<User> {
    return apiRequest<User>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(req),
    });
  }

  claimDailyCoins(): Promise<DailyRewardResponse> {
    return apiRequest<DailyRewardResponse>('/api/profile/daily-reward', {
      method: 'POST',
    });
  }

  submitReport(req: CreateReportRequest): Promise<void> {
    return apiRequest<void>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }
}

class MockProfileService implements IProfileService {
  async getMyProfile(): Promise<UserProfileResponse> {
    const db = getMockDb();
    const active = getActiveMockUser(db);
    if (!active) {
      throw new ServiceError('Vui lòng đăng nhập để xem hồ sơ.', 'UNAUTHORIZED', 401);
    }

    if (active.isGuest) {
      return {
        user: active,
        stats: { gamesPlayed: 0, gamesWon: 0, winRate: 0 },
        recentMatches: [],
      };
    }

    const record = db.users.find((u) => u.id === active.id);
    if (!record) {
      throw new ServiceError('Không tìm thấy hồ sơ người chơi.', 'NOT_FOUND', 404);
    }

    const winRate =
      record.gamesPlayed > 0
        ? Math.round((record.gamesWon / record.gamesPlayed) * 1000) / 10
        : 0;

    return {
      user: toPublicUser(record),
      stats: {
        gamesPlayed: record.gamesPlayed,
        gamesWon: record.gamesWon,
        winRate,
      },
      recentMatches: (db.userHistory[record.id] ?? []).slice(0, 20),
    };
  }

  async updateProfile(req: UpdateProfileRequest): Promise<User> {
    const db = getMockDb();
    const active = getActiveMockUser(db);
    if (!active || active.isGuest) {
      throw new ServiceError('Tài khoản khách không thể lưu hồ sơ.', 'FORBIDDEN', 403);
    }
    const { authService } = await import('./authService');
    const updatedUser = await authService.updateDisplayName(req.displayName);

    const latestDb = getMockDb();
    const record = latestDb.users.find((u) => u.id === active.id);
    if (!record) throw new ServiceError('Không tìm thấy tài khoản.', 'NOT_FOUND', 404);
    record.avatarId = req.avatarId;
    saveMockDb(latestDb);
    return { ...updatedUser, avatarId: req.avatarId };
  }

  async claimDailyCoins(): Promise<DailyRewardResponse> {
    const db = getMockDb();
    const active = getActiveMockUser(db);
    if (!active || active.isGuest) {
      throw new ServiceError('Hãy đăng ký tài khoản để nhận xu vui hằng ngày.', 'FORBIDDEN', 403);
    }
    const record = db.users.find((u) => u.id === active.id);
    if (!record) throw new ServiceError('Không tìm thấy tài khoản.', 'NOT_FOUND', 404);

    const today = new Date().toISOString().slice(0, 10);
    if (record.lastDailyClaimAt && record.lastDailyClaimAt.startsWith(today)) {
      throw new ServiceError('Hôm nay bạn đã nhận quà xu vui rồi, hãy quay lại ngày mai!', 'ALREADY_CLAIMED', 409);
    }

    const rewardAmount = 200;
    const now = new Date().toISOString();
    record.virtualCoins += rewardAmount;
    record.lastDailyClaimAt = now;
    saveMockDb(db);

    return {
      virtualCoins: record.virtualCoins,
      rewardAmount,
      claimedAt: now,
    };
  }

  async submitReport(req: CreateReportRequest): Promise<void> {
    const db = getMockDb();
    const active = getActiveMockUser(db);
    if (!active) {
      throw new ServiceError('Vui lòng đăng nhập để gửi báo cáo.', 'UNAUTHORIZED', 401);
    }

    const targetUser = db.users.find((u) => u.id === req.targetUserId);
    const roomPlayer = db.rooms
      .flatMap((r) => r.players)
      .find((p) => p.userId === req.targetUserId);

    db.reports.unshift({
      id: `rep_${Date.now()}`,
      reporterId: active.id,
      reporterName: active.displayName,
      targetUserId: req.targetUserId,
      targetUserName: targetUser?.displayName ?? roomPlayer?.displayName ?? 'Người chơi',
      targetUserStatus: targetUser?.status ?? 'Active',
      roomCode: req.roomCode,
      reason: req.reason,
      note: req.note.trim(),
      status: 'Pending',
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    });

    saveMockDb(db);
  }
}

export const profileService: IProfileService = USE_MOCK
  ? new MockProfileService()
  : new RealProfileService();
