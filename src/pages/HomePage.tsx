import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Hash,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react';
import { DisplayNamePrompt } from '../components/DisplayNamePrompt';
import { roomService } from '../services';
import { useApp } from '../store/AppContext';
import type { RoomSummary } from '../types';
import {
  clearActiveRoomSession,
  clearExplicitRoomLeave,
  hasExplicitRoomLeave,
  readActiveRoomSessionForUser,
} from '../utils/activeRoomStorage';
import { cn } from '../utils/cn';
import { getCallModeLabel, getSpeedLabel } from '../utils/format';

export function HomePage() {
  const { user, isAuthLoading, t, showToast, botMode } = useApp();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [joiningQuick, setJoiningQuick] = useState(false);
  const [resumableRoom, setResumableRoom] = useState<RoomSummary | null>(null);
  const [pendingAction, setPendingAction] = useState<
    | { type: 'playNow' }
    | { type: 'createRoom' }
    | { type: 'joinRoom'; code: string }
    | null
  >(null);

  const fetchRooms = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const data = await roomService.listPublicRooms();
      setRooms(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Không tải được danh sách phòng.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchRooms(false);
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchRooms(true);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [fetchRooms, botMode]);

  useEffect(() => {
    if (isAuthLoading) return;
    if (!user) {
      setResumableRoom(null);
      return;
    }

    const saved = readActiveRoomSessionForUser(user.id);
    if (!saved) {
      setResumableRoom(null);
      return;
    }

    let cancelled = false;
    void roomService
      .getRoomSummary(saved.roomCode)
      .then((meta) => {
        if (cancelled) return;
        const isFinished = meta.room.status === 'finished';
        const matchChangedAndFinished =
          Boolean(saved.matchId && meta.matchId && saved.matchId !== meta.matchId) &&
          isFinished;

        if (isFinished || matchChangedAndFinished) {
          clearActiveRoomSession();
          clearExplicitRoomLeave();
          setResumableRoom(null);
          return;
        }

        if (meta.room.status === 'playing' && !hasExplicitRoomLeave(saved.roomCode)) {
          navigate(`/rooms/${saved.roomCode}/play`, { replace: true });
          return;
        }

        setResumableRoom(meta.room);
      })
      .catch(() => {
        if (cancelled) return;
        clearActiveRoomSession();
        clearExplicitRoomLeave();
        setResumableRoom(null);
      });

    return () => {
      cancelled = true;
    };
  }, [user, isAuthLoading, navigate]);

  const executePlayNow = async () => {
    const waitingRoom = rooms.find(
      (r) => r.status === 'waiting' && !r.hasPassword && r.playerCount < r.maxPlayers
    );
    if (waitingRoom) {
      setJoiningQuick(true);
      try {
        await roomService.joinRoom(waitingRoom.code);
        navigate(`/rooms/${waitingRoom.code}`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Không vào được phòng.',
          'error'
        );
      } finally {
        setJoiningQuick(false);
      }
      return;
    }
    navigate('/rooms/new');
  };

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCodeInput.trim().toUpperCase();
    if (!cleaned) {
      showToast('Vui lòng nhập mã phòng.', 'warning');
      return;
    }
    if (!user) {
      setPendingAction({ type: 'joinRoom', code: cleaned });
      return;
    }
    navigate(`/rooms/${cleaned}`);
  };

  const handlePlayNow = async () => {
    if (!user) {
      setPendingAction({ type: 'playNow' });
      return;
    }
    await executePlayNow();
  };

  const handleNameReady = () => {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;
    if (action.type === 'createRoom') {
      navigate('/rooms/new');
    } else if (action.type === 'joinRoom') {
      navigate(`/rooms/${action.code}`);
    } else if (action.type === 'playNow') {
      void executePlayNow();
    }
  };

  const handleResumeRoom = () => {
    if (!resumableRoom) return;
    clearExplicitRoomLeave();
    navigate(
      resumableRoom.status === 'playing'
        ? `/rooms/${resumableRoom.code}/play`
        : `/rooms/${resumableRoom.code}`
    );
  };

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-12 flex-1 min-h-0 flex flex-col gap-3 sm:gap-12 overflow-hidden md:overflow-visible">
      {resumableRoom && (
        <div className="shrink-0 rounded-xl sm:rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/30 p-2.5 sm:p-4 flex items-center justify-between gap-2 sm:gap-4 shadow-xs">
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs sm:text-sm font-bold text-stone-900 dark:text-stone-100 truncate">
              {resumableRoom.status === 'playing'
                ? `Ván chơi ${resumableRoom.name} (${resumableRoom.code}) đang diễn ra`
                : `Phòng chờ ${resumableRoom.name} (${resumableRoom.code}) đang mở`}
            </div>
            <p className="hidden sm:block text-xs text-stone-600 dark:text-stone-300">
              Trạng thái tờ Lô Tô và các số đã đánh dấu của bạn đã được lưu lại.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResumeRoom}
            className="min-h-[32px] sm:min-h-[40px] px-3 sm:px-4 rounded-lg sm:rounded-xl bg-red-700 hover:bg-red-800 text-white text-[11px] sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current" />
            <span>Tiếp tục</span>
          </button>
        </div>
      )}

      {/* Hero Section */}
      <section className="shrink-0">
        <div className="max-w-3xl space-y-2.5 sm:space-y-6">
          <h1 className="font-display text-lg sm:text-4xl lg:text-5xl font-extrabold text-stone-900 dark:text-stone-50 sm:leading-tight">
            {t.home.heroTitle}
          </h1>

          <p className="text-xs sm:text-lg text-stone-600 dark:text-stone-300 leading-snug sm:leading-relaxed max-w-2xl line-clamp-2 sm:line-clamp-none">
            {t.home.heroSubtitle}
          </p>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-3 pt-0.5">
            <button
              type="button"
              onClick={() => void handlePlayNow()}
              disabled={joiningQuick}
              className="min-h-[36px] sm:min-h-[48px] px-3 sm:px-6 py-1.5 sm:py-3 rounded-xl bg-red-700 hover:bg-red-800 text-white font-semibold text-xs sm:text-base inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-colors shadow-sm whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current shrink-0" aria-hidden="true" />
              <span className="truncate">{joiningQuick ? 'Đang vào...' : t.home.playNow}</span>
            </button>

            <Link
              to="/rooms/new"
              className="min-h-[36px] sm:min-h-[48px] px-3 sm:px-6 py-1.5 sm:py-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-50 dark:hover:bg-stone-800 font-semibold text-xs sm:text-base inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{t.home.createRoom}</span>
            </Link>
          </div>

          {/* Form nhập mã phòng */}
          <form
            onSubmit={handleJoinByCode}
            className="pt-0.5 max-w-md flex items-center gap-2"
          >
            <div className="relative flex-1 min-w-0">
              <Hash
                className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-400 absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                placeholder={t.home.joinCodePlaceholder}
                maxLength={10}
                aria-label={t.home.joinByCodeTitle}
                className="w-full h-9 sm:h-12 pl-8 sm:pl-10 pr-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm font-medium uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
            <button
              type="submit"
              className="h-9 sm:h-12 px-3.5 sm:px-5 rounded-xl bg-stone-900 dark:bg-amber-500 dark:text-stone-950 text-white font-semibold text-xs sm:text-sm inline-flex items-center gap-1 sm:gap-1.5 hover:opacity-90 transition-opacity shrink-0 whitespace-nowrap"
            >
              <span>{t.home.joinButton}</span>
              <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
            </button>
          </form>
        </div>
      </section>

      {/* Danh sách phòng công khai */}
      <section className="flex-1 min-h-0 flex flex-col gap-2 sm:gap-5">
        <div className="shrink-0 flex items-end justify-between gap-3 border-b border-stone-200 dark:border-stone-800 pb-2 sm:pb-4">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-2xl font-bold text-stone-900 dark:text-stone-100">
              {t.home.publicRoomsTitle}
            </h2>
            <p className="text-[11px] sm:text-sm text-stone-500 dark:text-stone-400">
              {t.home.publicRoomsSubtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void fetchRooms(false)}
            className="min-h-[30px] sm:min-h-[40px] px-2.5 sm:px-3.5 py-1 sm:py-2 rounded-lg sm:rounded-xl border border-stone-200 dark:border-stone-700 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
            <span>{t.home.refresh}</span>
          </button>
        </div>

        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
            {[1, 2].map((idx) => (
              <div
                key={idx}
                className="h-28 sm:h-40 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-4 text-center space-y-2.5">
            <p className="text-xs sm:text-sm font-medium text-red-800 dark:text-red-300">
              {error}
            </p>
            <button
              type="button"
              onClick={() => void fetchRooms(false)}
              className="min-h-[34px] sm:min-h-[40px] px-4 py-1.5 rounded-xl bg-red-700 text-white text-xs sm:text-sm font-semibold"
            >
              {t.common.retry}
            </button>
          </div>
        ) : rooms.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1F1A18] p-5 sm:p-10 text-center space-y-2.5">
            <p className="text-stone-600 dark:text-stone-400 text-xs sm:text-sm">
              {t.home.noRooms}
            </p>
            <Link
              to="/rooms/new"
              className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[44px] px-4 sm:px-5 py-1.5 rounded-xl bg-red-700 text-white text-xs sm:text-sm font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>{t.home.createRoom}</span>
            </Link>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible thin-scrollbar pr-0.5 md:pr-0">
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
              {rooms.map((room) => {
                const isPlaying = room.status === 'playing';
                const isFinished = room.status === 'finished';
                const isFull = room.playerCount >= room.maxPlayers;
                const canRejoinThisRoom = Boolean(
                  resumableRoom &&
                    resumableRoom.code.toUpperCase() === room.code.toUpperCase()
                );
                const isLockedForNew = (isPlaying || isFinished) && !canRejoinThisRoom;
                const buttonDisabled = (isFull && !canRejoinThisRoom) || isLockedForNew;

                return (
                  <article
                    key={room.code}
                    className="rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2.5 sm:p-5 flex flex-col justify-between gap-2 sm:gap-4 shadow-sm hover:border-red-300 dark:hover:border-amber-700 transition-colors"
                  >
                    <div className="space-y-1 sm:space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">
                        <span className="font-mono font-bold tracking-wider text-stone-700 dark:text-stone-300">
                          {room.code}
                        </span>
                        <span
                          className={cn(
                            'font-semibold',
                            isPlaying
                              ? 'text-amber-700 dark:text-amber-400'
                              : isFinished
                              ? 'text-stone-500 dark:text-stone-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          )}
                        >
                          {isPlaying
                            ? t.home.statusPlaying
                            : isFinished
                            ? t.home.statusFinished
                            : t.home.statusWaiting}
                        </span>
                      </div>

                      <h3 className="font-bold text-sm sm:text-lg text-stone-900 dark:text-stone-100 leading-snug flex items-center gap-1.5">
                        <span className="truncate">{room.name}</span>
                        {room.hasPassword && (
                          <Lock
                            className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-400 shrink-0"
                            aria-label="Phòng có mật khẩu"
                          />
                        )}
                      </h3>

                      <p className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400 truncate">
                        Chủ phòng: {room.hostName} · {getSpeedLabel(room.callSpeed)} ·{' '}
                        {getCallModeLabel(room.callMode)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-2 sm:pt-3 border-t border-stone-100 dark:border-stone-800 gap-2">
                      <div className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-stone-700 dark:text-stone-300 tabular-nums">
                        <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-400" aria-hidden="true" />
                        <span>
                          {room.playerCount}/{room.maxPlayers} {t.home.playersCount}
                        </span>
                      </div>

                      {buttonDisabled ? (
                        <span
                          aria-disabled="true"
                          className="min-h-[30px] sm:min-h-[40px] px-3 sm:px-4 py-1 sm:py-2 rounded-lg sm:rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-stone-100 text-stone-400 dark:bg-stone-800 dark:text-stone-500 cursor-not-allowed"
                        >
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {isPlaying
                              ? 'Đã bắt đầu'
                              : isFinished
                              ? t.home.statusFinished
                              : 'Đã đầy'}
                          </span>
                        </span>
                      ) : (
                        <Link
                          to={canRejoinThisRoom && isPlaying ? `/rooms/${room.code}/play` : `/rooms/${room.code}`}
                          onClick={(e) => {
                            if (canRejoinThisRoom) {
                              clearExplicitRoomLeave();
                              return;
                            }
                            if (!user) {
                              e.preventDefault();
                              setPendingAction({ type: 'joinRoom', code: room.code });
                            }
                          }}
                          className={cn(
                            'min-h-[30px] sm:min-h-[40px] px-3 sm:px-4 py-1 sm:py-2 rounded-lg sm:rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0',
                            canRejoinThisRoom
                              ? 'bg-amber-500 hover:bg-amber-600 text-stone-950'
                              : 'bg-red-700 hover:bg-red-800 text-white'
                          )}
                        >
                          <span>{canRejoinThisRoom ? 'Vào lại' : t.home.joinRoom}</span>
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {pendingAction && (
        <DisplayNamePrompt
          mode="modal"
          title={
            pendingAction.type === 'createRoom'
              ? 'Nhập tên hiển thị để tạo phòng'
              : pendingAction.type === 'joinRoom'
              ? `Nhập tên để vào phòng ${pendingAction.code}`
              : 'Nhập tên hiển thị để chơi ngay'
          }
          description="Trò chơi không yêu cầu đăng nhập — bạn chỉ cần nhập tên hiển thị cho phiên chơi này."
          submitLabel={
            pendingAction.type === 'createRoom' ? 'Tiếp tục tạo phòng' : 'Vào chơi ngay'
          }
          onSuccess={handleNameReady}
          onCancel={() => setPendingAction(null)}
        />
      )}
    </div>
  );
}
