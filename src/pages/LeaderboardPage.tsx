import { useCallback, useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { leaderboardService } from '../services';
import { useApp } from '../store/AppContext';
import type { LeaderboardEntry, LeaderboardPeriod } from '../types';
import { cn } from '../utils/cn';

const PERIOD_TABS: Array<{ id: LeaderboardPeriod; label: string }> = [
  { id: 'day', label: 'Hôm nay' },
  { id: 'week', label: 'Tuần này' },
  { id: 'month', label: 'Tháng này' },
  { id: 'all', label: 'Tất cả' },
];

export function LeaderboardPage() {
  const { user, t } = useApp();
  const [period, setPeriod] = useState<LeaderboardPeriod>('all');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async (selected: LeaderboardPeriod) => {
    setLoading(true);
    setError(null);
    try {
      const data = await leaderboardService.getLeaderboard(selected);
      setEntries(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Không tải được bảng xếp hạng.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeaderboard(period);
  }, [period, loadLeaderboard]);

  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-2.5 sm:py-8 flex-1 min-h-0 flex flex-col gap-2.5 sm:gap-6 overflow-hidden md:overflow-visible">
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-end justify-between gap-2 sm:gap-4">
        <div>
          <h1 className="font-display text-lg sm:text-3xl font-bold flex items-center gap-2">
            <Trophy className="w-5 h-5 sm:w-7 sm:h-7 text-amber-500 shrink-0" aria-hidden="true" />
            <span>Bảng xếp hạng Phố Hội</span>
          </h1>
          <p className="hidden sm:block text-sm text-stone-500 dark:text-stone-400 mt-1">
            Xếp hạng theo số ván thắng KINH. Điểm và xu ảo chỉ mang tính chất giải trí.
          </p>
        </div>

        <div
          className="grid grid-cols-4 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/80"
          role="tablist"
          aria-label="Khoảng thời gian xếp hạng"
        >
          {PERIOD_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={period === tab.id}
              onClick={() => setPeriod(tab.id)}
              className={cn(
                'min-h-[30px] sm:min-h-[38px] px-1.5 sm:px-3.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap text-center',
                period === tab.id
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-8 sm:p-10 text-center text-xs sm:text-sm text-stone-500">
            {t.common.loading}
          </div>
        ) : error ? (
          <div className="p-8 sm:p-10 text-center space-y-3">
            <p className="text-xs sm:text-sm text-red-700 dark:text-red-400">{error}</p>
            <button
              type="button"
              onClick={() => void loadLeaderboard(period)}
              className="min-h-[36px] sm:min-h-[40px] px-4 rounded-xl bg-red-700 text-white text-xs sm:text-sm font-semibold"
            >
              {t.common.retry}
            </button>
          </div>
        ) : entries.length === 0 ? (
          <div className="p-8 sm:p-10 text-center text-xs sm:text-sm text-stone-500">
            Chưa có dữ liệu xếp hạng trong khoảng thời gian này.
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto md:overflow-visible">
            <table className="w-full text-xs sm:text-sm text-left">
              <thead className="sticky top-0 z-10 border-b border-stone-200 dark:border-stone-800 text-[11px] sm:text-xs text-stone-500 dark:text-stone-400 bg-stone-50 dark:bg-stone-900">
                <tr>
                  <th className="py-2 px-2.5 sm:py-3 sm:px-4 w-12 sm:w-16">Hạng</th>
                  <th className="py-2 px-2 sm:py-3 sm:px-4">Người chơi</th>
                  <th className="py-2 px-2 sm:py-3 sm:px-4 text-right whitespace-nowrap">Thắng</th>
                  <th className="py-2 px-4 text-right hidden sm:table-cell">Số ván</th>
                  <th className="py-2 px-4 text-right hidden sm:table-cell">Tỉ lệ</th>
                  <th className="py-2 px-2.5 sm:py-3 sm:px-4 text-right whitespace-nowrap">Xu vui</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {entries.map((item) => {
                  const isMe = user?.id === item.userId;
                  return (
                    <tr
                      key={item.userId}
                      className={cn(
                        isMe && 'bg-amber-50/70 dark:bg-amber-950/30'
                      )}
                    >
                      <td className="py-2 px-2.5 sm:py-3.5 sm:px-4 font-extrabold tabular-nums">
                        <span
                          className={cn(
                            item.rank === 1 && 'text-amber-600 dark:text-amber-400',
                            item.rank === 2 && 'text-stone-600 dark:text-stone-300',
                            item.rank === 3 && 'text-orange-700 dark:text-orange-400'
                          )}
                        >
                          #{item.rank}
                        </span>
                      </td>
                      <td className="py-2 px-2 sm:py-3.5 sm:px-4">
                        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                          <Avatar
                            avatarId={item.avatarId}
                            name={item.displayName}
                            size="sm"
                          />
                          <span className="font-semibold truncate">
                            {item.displayName}
                            {isMe ? ' (Bạn)' : ''}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-2 sm:py-3.5 sm:px-4 text-right font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {item.gamesWon}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums hidden sm:table-cell text-stone-600 dark:text-stone-400">
                        {item.gamesPlayed}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums hidden sm:table-cell text-stone-600 dark:text-stone-400">
                        {item.winRate}%
                      </td>
                      <td className="py-2 px-2.5 sm:py-3.5 sm:px-4 text-right font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                        {item.virtualCoins.toLocaleString('vi-VN')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
