import type { LeaderboardEntry, LeaderboardPeriod } from '../types';
import { USE_MOCK, apiRequest } from './apiClient';
import { getMockDb } from './mockDatabase';

export interface ILeaderboardService {
  getLeaderboard(period: LeaderboardPeriod): Promise<LeaderboardEntry[]>;
}

class RealLeaderboardService implements ILeaderboardService {
  getLeaderboard(period: LeaderboardPeriod): Promise<LeaderboardEntry[]> {
    return apiRequest<LeaderboardEntry[]>(
      `/api/leaderboard?period=${encodeURIComponent(period)}`
    );
  }
}

class MockLeaderboardService implements ILeaderboardService {
  async getLeaderboard(period: LeaderboardPeriod): Promise<LeaderboardEntry[]> {
    const db = getMockDb();
    const activeUsers = db.users.filter((u) => u.status === 'Active');

    const mapped = activeUsers.map((u) => {
      const winsByPeriod =
        period === 'day'
          ? u.dailyWins
          : period === 'week'
          ? u.weeklyWins
          : period === 'month'
          ? u.monthlyWins
          : u.gamesWon;

      const winRate =
        u.gamesPlayed > 0
          ? Math.round((u.gamesWon / u.gamesPlayed) * 1000) / 10
          : 0;

      return {
        userId: u.id,
        displayName: u.displayName,
        avatarId: u.avatarId,
        gamesPlayed: u.gamesPlayed,
        gamesWon: winsByPeriod,
        winRate,
        virtualCoins: u.virtualCoins,
      };
    });

    mapped.sort((a, b) => {
      if (b.gamesWon !== a.gamesWon) return b.gamesWon - a.gamesWon;
      return b.virtualCoins - a.virtualCoins;
    });

    return mapped.map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));
  }
}

export const leaderboardService: ILeaderboardService = USE_MOCK
  ? new MockLeaderboardService()
  : new RealLeaderboardService();
