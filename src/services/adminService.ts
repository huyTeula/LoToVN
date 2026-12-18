import type {
  AdminDashboardStats,
  AdminMatchRecord,
  AdminUserListQuery,
  PagedResult,
  PlayerReport,
  RoomSummary,
  User,
} from '../types';
import { USE_MOCK, ServiceError, apiRequest } from './apiClient';
import {
  computeMockAdminStats,
  getActiveMockUser,
  getMockDb,
  saveMockDb,
  toPublicUser,
} from './mockDatabase';

export interface IAdminService {
  getDashboardStats(): Promise<AdminDashboardStats>;
  listUsers(query: AdminUserListQuery): Promise<PagedResult<User>>;
  toggleUserLock(userId: string, lock: boolean): Promise<User>;
  listMatches(): Promise<AdminMatchRecord[]>;
  getMatchDetail(matchId: string): Promise<AdminMatchRecord>;
  listReports(): Promise<PlayerReport[]>;
  resolveReport(
    reportId: string,
    status: 'Resolved' | 'Dismissed',
    lockTargetUser?: boolean
  ): Promise<PlayerReport>;
  listActiveRooms(): Promise<RoomSummary[]>;
  closeRoom(code: string): Promise<void>;
}

class RealAdminService implements IAdminService {
  getDashboardStats(): Promise<AdminDashboardStats> {
    return apiRequest<AdminDashboardStats>('/api/admin/stats');
  }

  listUsers(query: AdminUserListQuery): Promise<PagedResult<User>> {
    const params = new URLSearchParams({
      page: String(query.page),
      pageSize: String(query.pageSize),
    });
    if (query.search) params.set('search', query.search);
    if (query.status && query.status !== 'all') params.set('status', query.status);
    return apiRequest<PagedResult<User>>(`/api/admin/users?${params.toString()}`);
  }

  toggleUserLock(userId: string, lock: boolean): Promise<User> {
    return apiRequest<User>(`/api/admin/users/${encodeURIComponent(userId)}/lock`, {
      method: 'POST',
      body: JSON.stringify({ lock }),
    });
  }

  listMatches(): Promise<AdminMatchRecord[]> {
    return apiRequest<AdminMatchRecord[]>('/api/admin/matches');
  }

  getMatchDetail(matchId: string): Promise<AdminMatchRecord> {
    return apiRequest<AdminMatchRecord>(
      `/api/admin/matches/${encodeURIComponent(matchId)}`
    );
  }

  listReports(): Promise<PlayerReport[]> {
    return apiRequest<PlayerReport[]>('/api/admin/reports');
  }

  resolveReport(
    reportId: string,
    status: 'Resolved' | 'Dismissed',
    lockTargetUser = false
  ): Promise<PlayerReport> {
    return apiRequest<PlayerReport>(
      `/api/admin/reports/${encodeURIComponent(reportId)}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify({ status, lockTargetUser }),
      }
    );
  }

  listActiveRooms(): Promise<RoomSummary[]> {
    return apiRequest<RoomSummary[]>('/api/admin/rooms');
  }

  closeRoom(code: string): Promise<void> {
    return apiRequest<void>(`/api/admin/rooms/${encodeURIComponent(code)}/close`, {
      method: 'POST',
    });
  }
}

function assertMockAdmin(): void {
  const db = getMockDb();
  const active = getActiveMockUser(db);
  if (!active || active.role !== 'Admin') {
    throw new ServiceError('Bạn không có quyền truy cập khu vực quản trị.', 'FORBIDDEN', 403);
  }
}

class MockAdminService implements IAdminService {
  async getDashboardStats(): Promise<AdminDashboardStats> {
    assertMockAdmin();
    return computeMockAdminStats(getMockDb());
  }

  async listUsers(query: AdminUserListQuery): Promise<PagedResult<User>> {
    assertMockAdmin();
    const db = getMockDb();
    let filtered = db.users.map(toPublicUser);

    if (query.search?.trim()) {
      const q = query.search.trim().toLowerCase();
      filtered = filtered.filter(
        (u) =>
          u.displayName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q)
      );
    }

    if (query.status && query.status !== 'all') {
      filtered = filtered.filter((u) => u.status === query.status);
    }

    const totalCount = filtered.length;
    const start = (query.page - 1) * query.pageSize;
    const items = filtered.slice(start, start + query.pageSize);
    return {
      items,
      totalCount,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async toggleUserLock(userId: string, lock: boolean): Promise<User> {
    assertMockAdmin();
    const db = getMockDb();
    const target = db.users.find((u) => u.id === userId);
    if (!target) throw new ServiceError('Không tìm thấy người chơi.', 'NOT_FOUND', 404);
    if (target.role === 'Admin') {
      throw new ServiceError('Không thể khóa tài khoản Quản trị viên.', 'FORBIDDEN', 403);
    }
    target.status = lock ? 'Locked' : 'Active';

    db.reports.forEach((rep) => {
      if (rep.targetUserId === userId) {
        rep.targetUserStatus = target.status;
      }
    });

    saveMockDb(db);
    return toPublicUser(target);
  }

  async listMatches(): Promise<AdminMatchRecord[]> {
    assertMockAdmin();
    return getMockDb().matches;
  }

  async getMatchDetail(matchId: string): Promise<AdminMatchRecord> {
    assertMockAdmin();
    const match = getMockDb().matches.find((m) => m.matchId === matchId);
    if (!match) throw new ServiceError('Không tìm thấy ván đấu.', 'NOT_FOUND', 404);
    return match;
  }

  async listReports(): Promise<PlayerReport[]> {
    assertMockAdmin();
    return getMockDb().reports;
  }

  async resolveReport(
    reportId: string,
    status: 'Resolved' | 'Dismissed',
    lockTargetUser = false
  ): Promise<PlayerReport> {
    assertMockAdmin();
    const db = getMockDb();
    const report = db.reports.find((r) => r.id === reportId);
    if (!report) throw new ServiceError('Không tìm thấy báo cáo.', 'NOT_FOUND', 404);

    report.status = status;
    report.resolvedAt = new Date().toISOString();

    if (lockTargetUser) {
      const target = db.users.find((u) => u.id === report.targetUserId);
      if (target && target.role !== 'Admin') {
        target.status = 'Locked';
        report.targetUserStatus = 'Locked';
      }
    }

    saveMockDb(db);
    return { ...report };
  }

  async listActiveRooms(): Promise<RoomSummary[]> {
    assertMockAdmin();
    return getMockDb().rooms.map((r) => ({
      ...r.summary,
      playerCount: r.players.length,
    }));
  }

  async closeRoom(code: string): Promise<void> {
    assertMockAdmin();
    const db = getMockDb();
    db.rooms = db.rooms.filter(
      (r) => r.summary.code.toUpperCase() !== code.trim().toUpperCase()
    );
    saveMockDb(db);
  }
}

export const adminService: IAdminService = USE_MOCK
  ? new MockAdminService()
  : new RealAdminService();
