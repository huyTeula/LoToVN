import React, { useCallback, useEffect, useState } from 'react';
import { Coins, Gift, Save } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { DisplayNamePrompt } from '../components/DisplayNamePrompt';
import { AVATAR_PRESETS } from '../data/avatars';
import { profileService } from '../services';
import { useApp } from '../store/AppContext';
import type { UserProfileResponse } from '../types';
import { cn } from '../utils/cn';
import { formatDateTimeVi, formatDateVi } from '../utils/format';

export function ProfilePage() {
  const { user, refreshUser, updateDisplayName, showToast, t } = useApp();
  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [avatarId, setAvatarId] = useState('lantern');
  const [mobileTab, setMobileTab] = useState<'info' | 'stats' | 'history'>('info');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [claiming, setClaiming] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const data = await profileService.getMyProfile();
      setProfile(data);
      setDisplayName(data.user.displayName);
      setAvatarId(data.user.avatarId);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không tải được hồ sơ.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (user) {
      void loadProfile();
    } else {
      setLoading(false);
    }
  }, [user, loadProfile]);

  if (!user) {
    return (
      <DisplayNamePrompt
        title="Nhập tên hiển thị của bạn"
        description="Game không yêu cầu đăng nhập — nhập tên hiển thị để tham gia các phòng chơi."
        submitLabel="Lưu tên"
      />
    );
  }

  if (loading || !profile) {
    return (
      <div className="w-full max-w-5xl mx-auto px-4 py-6 flex-1 min-h-0 flex flex-col justify-center text-center text-sm text-stone-500">
        {t.common.loading}
      </div>
    );
  }

  const todayKey = new Date().toISOString().slice(0, 10);
  const alreadyClaimedToday = Boolean(
    profile.user.lastDailyClaimAt?.startsWith(todayKey)
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (displayName.trim().length < 2) {
      showToast('Tên hiển thị cần ít nhất 2 ký tự.', 'warning');
      return;
    }
    setSaving(true);
    try {
      if (profile.user.isGuest) {
        const updated = await updateDisplayName(displayName.trim());
        setProfile((prev) => (prev ? { ...prev, user: updated } : prev));
        showToast('Đã cập nhật tên hiển thị!', 'success');
      } else {
        const updated = await profileService.updateProfile({
          displayName: displayName.trim(),
          avatarId,
        });
        setProfile((prev) => (prev ? { ...prev, user: updated } : prev));
        await refreshUser();
        showToast('Đã cập nhật hồ sơ!', 'success');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không cập nhật được hồ sơ.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleClaimDaily = async () => {
    setClaiming(true);
    try {
      const res = await profileService.claimDailyCoins();
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              user: {
                ...prev.user,
                virtualCoins: res.virtualCoins,
                lastDailyClaimAt: res.claimedAt,
              },
            }
          : prev
      );
      await refreshUser();
      showToast(`Đã nhận +${res.rewardAmount} xu vui miễn phí hôm nay!`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể nhận quà hôm nay.',
        'warning'
      );
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-3 sm:px-6 py-2.5 sm:py-8 flex-1 min-h-0 flex flex-col gap-2.5 sm:gap-8 overflow-hidden md:overflow-visible">
      {/* Tabs chuyển đổi trên mobile (< md) */}
      <div className="md:hidden shrink-0 grid grid-cols-3 gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/70">
        <button
          type="button"
          onClick={() => setMobileTab('info')}
          className={cn(
            'min-h-[32px] px-1.5 rounded-lg text-[11px] font-semibold truncate',
            mobileTab === 'info'
              ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
              : 'text-stone-600 dark:text-stone-300'
          )}
        >
          Hồ sơ
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('stats')}
          className={cn(
            'min-h-[32px] px-1.5 rounded-lg text-[11px] font-semibold truncate',
            mobileTab === 'stats'
              ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
              : 'text-stone-600 dark:text-stone-300'
          )}
        >
          Xu & Thống kê
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('history')}
          className={cn(
            'min-h-[32px] px-1.5 rounded-lg text-[11px] font-semibold truncate',
            mobileTab === 'history'
              ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
              : 'text-stone-600 dark:text-stone-300'
          )}
        >
          Lịch sử ({profile.recentMatches.length})
        </button>
      </div>

      <div
        className={cn(
          'grid md:grid-cols-12 gap-4 sm:gap-6 items-start',
          mobileTab === 'history'
            ? 'hidden md:grid'
            : 'flex-1 min-h-0 md:flex-none overflow-y-auto md:overflow-visible'
        )}
      >
        {/* Thông tin & chỉnh sửa hồ sơ */}
        <form
          onSubmit={handleSave}
          className={cn(
            'md:col-span-7 rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-6 space-y-3 sm:space-y-6 shadow-sm',
            mobileTab !== 'info' && 'hidden md:block'
          )}
        >
          <div className="flex items-center gap-3 sm:gap-4">
            <Avatar avatarId={avatarId} name={displayName} size="lg" />
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-2xl font-bold truncate">
                {profile.user.displayName}
              </h1>
              <p className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                Tham gia từ {formatDateVi(profile.user.joinedAt)}
                {profile.user.email ? ` · ${profile.user.email}` : ''}
              </p>
            </div>
          </div>

          {profile.user.isGuest ? (
            <div className="space-y-3 sm:space-y-4">
              <div className="p-3 sm:p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
                Bạn có thể sửa tên hiển thị khi đang không trong ván đấu. Nếu đã tạo phòng đang chờ, phòng vẫn thuộc quyền chủ phòng của bạn.
              </div>
              <div className="space-y-1">
                <label htmlFor="guest-profile-name" className="block text-xs sm:text-sm font-medium">
                  Tên hiển thị
                </label>
                <input
                  id="guest-profile-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={40}
                  className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] sm:min-h-[44px] px-4 sm:px-6 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>{saving ? 'Đang lưu...' : 'Lưu tên hiển thị'}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <label htmlFor="profile-name" className="block text-xs sm:text-sm font-medium">
                  Tên hiển thị
                </label>
                <input
                  id="profile-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={32}
                  className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs sm:text-sm font-medium">Chọn biểu tượng đại diện</span>
                <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setAvatarId(preset.id)}
                      className={cn(
                        'p-1.5 sm:p-2 rounded-xl border flex flex-col items-center gap-1 transition-colors min-w-0',
                        avatarId === preset.id
                          ? 'border-red-700 bg-red-50/70 dark:bg-red-950/30 dark:border-amber-500'
                          : 'border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800'
                      )}
                    >
                      <Avatar avatarId={preset.id} name={preset.label} size="sm" />
                      <span className="text-[10px] sm:text-[11px] font-medium truncate max-w-full">
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] sm:min-h-[44px] px-4 sm:px-6 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>{saving ? 'Đang lưu...' : t.common.save}</span>
              </button>
            </>
          )}
        </form>

        {/* Thống kê & Xu ảo miễn phí */}
        <div
          className={cn(
            'md:col-span-5 space-y-3 sm:space-y-5',
            mobileTab !== 'stats' && 'hidden md:block'
          )}
        >
          <div className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-6 space-y-2.5 sm:space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs sm:text-sm font-semibold text-stone-600 dark:text-stone-400">
                Xu vui tích lũy
              </span>
              <Coins className="w-4 h-4 sm:w-5 sm:h-5 text-amber-500" aria-hidden="true" />
            </div>

            <div className="text-2xl sm:text-3xl font-extrabold tabular-nums text-amber-700 dark:text-amber-400">
              {profile.user.virtualCoins.toLocaleString('vi-VN')} xu
            </div>

            <p className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
              Xu ảo chỉ dùng làm điểm vui và xếp hạng giải trí, hoàn toàn không có giá trị quy đổi tiền thật.
            </p>

            {!profile.user.isGuest && (
              <button
                type="button"
                disabled={alreadyClaimedToday || claiming}
                onClick={() => void handleClaimDaily()}
                className="w-full min-h-[38px] sm:min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-stone-950 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2"
              >
                <Gift className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>
                  {alreadyClaimedToday
                    ? 'Đã nhận xu vui hôm nay'
                    : claiming
                    ? 'Đang nhận...'
                    : 'Điểm danh nhận +200 xu vui'}
                </span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2.5 sm:p-4 text-center shadow-sm">
              <div className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">Số ván</div>
              <div className="text-lg sm:text-2xl font-bold tabular-nums mt-0.5 sm:mt-1">
                {profile.stats.gamesPlayed}
              </div>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2.5 sm:p-4 text-center shadow-sm">
              <div className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">Số thắng</div>
              <div className="text-lg sm:text-2xl font-bold tabular-nums mt-0.5 sm:mt-1 text-emerald-700 dark:text-emerald-400">
                {profile.stats.gamesWon}
              </div>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2.5 sm:p-4 text-center shadow-sm">
              <div className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">Tỉ lệ thắng</div>
              <div className="text-lg sm:text-2xl font-bold tabular-nums mt-0.5 sm:mt-1">
                {profile.stats.winRate}%
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Lịch sử 20 ván gần nhất */}
      <section
        className={cn(
          'flex-1 min-h-0 flex flex-col md:block rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-6 space-y-2.5 sm:space-y-4 shadow-sm overflow-hidden md:overflow-visible',
          mobileTab !== 'history' && 'hidden md:block'
        )}
      >
        <h2 className="shrink-0 font-display text-base sm:text-xl font-bold">Lịch sử 20 ván gần nhất</h2>

        {profile.recentMatches.length === 0 ? (
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 py-5 text-center">
            Bạn chưa hoàn thành ván nào. Hãy tham gia một phòng để bắt đầu!
          </p>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto md:overflow-visible">
            <table className="w-full text-xs sm:text-sm text-left">
              <thead className="sticky top-0 z-10 bg-white dark:bg-[#1F1A18] border-b border-stone-200 dark:border-stone-800 text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">
                <tr>
                  <th className="py-2 pr-3 sm:pr-4">Phòng</th>
                  <th className="py-2 pr-3 sm:pr-4 hidden sm:table-cell">Thời gian</th>
                  <th className="py-2 pr-3 sm:pr-4 hidden sm:table-cell">Số tờ</th>
                  <th className="py-2 pr-3 sm:pr-4">Số hô</th>
                  <th className="py-2 pr-3 sm:pr-4">Kết quả</th>
                  <th className="py-2 text-right">Thưởng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {profile.recentMatches.map((m) => (
                  <tr key={m.matchId}>
                    <td className="py-2 pr-3 sm:py-3 sm:pr-4 font-medium">
                      {m.roomName}{' '}
                      <span className="text-[11px] text-stone-400 font-mono">({m.roomCode})</span>
                    </td>
                    <td className="py-3 pr-4 text-stone-500 dark:text-stone-400 tabular-nums hidden sm:table-cell">
                      {formatDateTimeVi(m.playedAt)}
                    </td>
                    <td className="py-3 pr-4 tabular-nums hidden sm:table-cell">{m.ticketsUsed}</td>
                    <td className="py-2 pr-3 sm:py-3 sm:pr-4 tabular-nums">{m.calledCount}</td>
                    <td className="py-2 pr-3 sm:py-3 sm:pr-4 font-semibold whitespace-nowrap">
                      {m.isWinner ? (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Thắng KINH
                        </span>
                      ) : (
                        <span className="text-stone-500 dark:text-stone-400">
                          Tham gia
                        </span>
                      )}
                    </td>
                    <td className="py-2 sm:py-3 text-right font-semibold tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap">
                      +{m.coinsEarned} xu
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
