import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Bot, Crown, Play, Plus, Power } from 'lucide-react';
import { DisplayNamePrompt } from '../components/DisplayNamePrompt';
import { LotoBall } from '../components/LotoBall';
import { LotoTicket } from '../components/LotoTicket';
import { ConfirmModal, ConnectionBanner, ReportModal } from '../components/Modals';
import { NumberBoard } from '../components/NumberBoard';
import { RoomPlayersPanel } from '../components/RoomPlayersPanel';
import { ServiceError, gameHub, isFirebaseConfigured, roomService } from '../services';
import {
  BOT_MODE_CHANGED_EVENT,
  MAX_PLAYER_BOTS_PER_ROOM,
} from '../services/botScript';
import {
  subscribeRoomPlayersHostFirestore,
  updateRoomPlayerCountFirestore,
} from '../services/firebaseRoomStore';
import { useApp } from '../store/AppContext';
import { getCallModeLabel, getSpeedLabel } from '../utils/format';
import type {
  HubConnectionState,
  RoomDetail,
} from '../types';
import {
  clearActiveRoomSession,
  clearExplicitRoomLeave,
  hasExplicitRoomLeave,
  readActiveRoomSessionForUser,
  saveActiveRoomSession,
} from '../utils/activeRoomStorage';
import { cn } from '../utils/cn';
import { mergeRoomLiteUpdate } from '../utils/roomDetailMerge';

export function LobbyPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { user, t, showToast, botMode } = useApp();

  const [detail, setDetail] = useState<RoomDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [addingBot, setAddingBot] = useState(false);
  const [refreshingPlayers, setRefreshingPlayers] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [connState, setConnState] = useState<HubConnectionState>('connected');
  const [mobileTab, setMobileTab] = useState<'main' | 'players'>('main');
  const [reportTarget, setReportTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const detailRef = useRef<RoomDetail | null>(null);
  const hostLatestCountRef = useRef<number>(1);
  const lastWrittenCountRef = useRef<number | null>(null);

  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);

  const userId = user?.id ?? null;

  const restoreSavedLobbyStateIfNeeded = useCallback(
    async (joined: RoomDetail): Promise<RoomDetail> => {
      return joined;
    },
    []
  );

  const loadRoom = useCallback(async () => {
    setLoading(true);
    setError(null);
    clearExplicitRoomLeave();
    try {
      const joinedRaw = await roomService.joinRoom(code);
      const joined = await restoreSavedLobbyStateIfNeeded(joinedRaw);
      setDetail(joined);
      setNeedsPassword(false);

      if (joined.room.status === 'finished') {
        clearActiveRoomSession();
      } else if (joined.room.status === 'playing') {
        navigate(`/rooms/${joined.room.code}/play`, { replace: true });
      }
    } catch (err) {
      if (err instanceof ServiceError && err.code === 'INVALID_ROOM_PASSWORD') {
        setNeedsPassword(true);
      } else {
        if (err instanceof ServiceError && err.code === 'ROOM_NOT_FOUND') {
          clearActiveRoomSession();
        }
        setError(err instanceof Error ? err.message : 'Không vào được phòng.');
      }
    } finally {
      setLoading(false);
    }
  }, [code, navigate, restoreSavedLobbyStateIfNeeded]);

  useEffect(() => {
    if (!userId) return;
    void loadRoom();
  }, [userId, loadRoom]);

  useEffect(() => {
    if (!user?.id || !user.displayName) return;
    setDetail((prev) => {
      if (!prev || prev.room.status !== 'waiting') return prev;
      const isHost = prev.room.hostId === user.id;
      const me = prev.players.find((p) => p.userId === user.id);
      const hostNameChanged = isHost && prev.room.hostName !== user.displayName;
      const playerNameChanged = Boolean(me && me.displayName !== user.displayName);
      if (!hostNameChanged && !playerNameChanged) return prev;
      return {
        ...prev,
        room: hostNameChanged ? { ...prev.room, hostName: user.displayName } : prev.room,
        players: playerNameChanged
          ? prev.players.map((p) =>
              p.userId === user.id ? { ...p, displayName: user.displayName } : p
            )
          : prev.players,
      };
    });
  }, [user?.id, user?.displayName]);

  useEffect(() => {
    if (!detail || !user) return;
    if (detail.room.status === 'finished') {
      clearActiveRoomSession();
      return;
    }
    if (hasExplicitRoomLeave(detail.room.code)) return;

    const mePlayer = detail.players.find((p) => p.userId === user.id);
    if (!mePlayer) return;

    const prev = readActiveRoomSessionForUser(user.id);
    const preservedMarked =
      prev &&
      prev.roomCode === detail.room.code &&
      prev.matchId === detail.gameState.matchId
        ? prev.markedNumbers
        : [];

    saveActiveRoomSession({
      userId: user.id,
      roomCode: detail.room.code,
      matchId: detail.gameState.matchId,
      roomStatus: detail.room.status,
      selectedTicket: mePlayer.isHost
        ? null
        : detail.gameState.myTickets[0] ?? null,
      candidateTickets: [],
      markMode: 'auto',
      markedNumbers: mePlayer.isHost ? [] : preservedMarked,
    });
  }, [detail, user]);

  useEffect(() => {
    if (!detail || !user) return;
    let active = true;

    void gameHub.connect(detail.room.code, {
      onConnectionStateChange: (state) => {
        if (!active) return;
        setConnState(state);
      },
      onRoomUpdated: (updated) => {
        if (!active || hasExplicitRoomLeave(updated.room.code)) return;
        const stillInRoom = updated.players.some((p) => p.userId === user.id);
        if (!stillInRoom && updated.room.status !== 'finished') return;

        setDetail(updated);
        if (updated.room.status === 'finished') {
          clearActiveRoomSession();
        } else if (updated.room.status === 'playing') {
          navigate(`/rooms/${updated.room.code}/play`, {
            state: { prefetchedRoom: updated },
          });
        }
      },
      onRoomLiteUpdated: (lite) => {
        if (!active || hasExplicitRoomLeave(lite.room.code)) return;
        const current = detailRef.current;
        const merged = current ? mergeRoomLiteUpdate(current, lite) : null;
        if (merged) {
          detailRef.current = merged;
          setDetail(merged);
        } else {
          setDetail((prev) => (prev ? mergeRoomLiteUpdate(prev, lite) : prev));
        }
        if (lite.room.status === 'finished') {
          clearActiveRoomSession();
        } else if (lite.room.status === 'playing') {
          navigate(`/rooms/${lite.room.code}/play`, {
            state: merged ? { prefetchedRoom: merged } : undefined,
          });
        }
      },
      onKicked: (reason) => {
        if (!active) return;
        clearActiveRoomSession();
        showToast(reason || 'Bạn đã bị mời khỏi phòng.', 'warning');
        navigate('/');
      },
      onRoomClosed: (reason) => {
        if (!active) return;
        clearActiveRoomSession();
        showToast(reason || 'Chủ phòng đã kết thúc phòng chơi.', 'info');
        navigate('/');
      },
    });

    return () => {
      active = false;
      void gameHub.disconnect(detail.room.code);
    };
  }, [detail?.room.code, user?.id, navigate, showToast]);

  const syncedRoomCode = detail?.room.code ?? null;
  const syncedRoomStatus = detail?.room.status ?? null;
  const syncedHostId = detail?.room.hostId ?? null;
  const isCurrentUserHostWaiting = Boolean(
    syncedRoomCode &&
      user &&
      syncedHostId &&
      syncedHostId === user.id &&
      syncedRoomStatus === 'waiting' &&
      isFirebaseConfigured &&
      !syncedHostId.startsWith('bot_')
  );

  // Chỉ Chủ phòng mới theo dõi danh sách người chơi trong phòng chờ và ghi playerCount mỗi 15 giây khi có thay đổi
  useEffect(() => {
    if (!isCurrentUserHostWaiting || !syncedRoomCode) return;
    hostLatestCountRef.current = detailRef.current?.players.length || 1;
    lastWrittenCountRef.current = detailRef.current?.room.playerCount ?? null;

    const unsubscribe = subscribeRoomPlayersHostFirestore(syncedRoomCode, {
      onPlayers: (players, count) => {
        hostLatestCountRef.current = count;
        setDetail((prev) =>
          prev && prev.room.code === syncedRoomCode
            ? {
                ...prev,
                players,
                room: { ...prev.room, playerCount: count },
              }
            : prev
        );
      },
    });

    const flushTimer = window.setInterval(() => {
      const latest = hostLatestCountRef.current;
      if (latest > 0 && lastWrittenCountRef.current !== latest) {
        lastWrittenCountRef.current = latest;
        void updateRoomPlayerCountFirestore(syncedRoomCode, latest);
      }
    }, 15_000);

    return () => {
      unsubscribe();
      window.clearInterval(flushTimer);
    };
  }, [isCurrentUserHostWaiting, syncedRoomCode]);

  useEffect(() => {
    if (!detail?.room.code || typeof window === 'undefined') return;
    const roomCode = detail.room.code;
    const isLocalBotHosted = detail.room.hostId.startsWith('bot_');
    const onBotModeChanged = () => {
      if (!isLocalBotHosted) return;
      void roomService
        .getRoom(roomCode)
        .then((refreshed) => {
          setDetail(refreshed);
        })
        .catch(() => {
          clearActiveRoomSession();
          navigate('/');
        });
    };
    window.addEventListener(BOT_MODE_CHANGED_EVENT, onBotModeChanged);
    return () => {
      window.removeEventListener(BOT_MODE_CHANGED_EVENT, onBotModeChanged);
    };
  }, [detail?.room.code, detail?.room.hostId, navigate]);

  if (!user) {
    return (
      <DisplayNamePrompt
        title={`Vào phòng ${code.toUpperCase()}`}
        description="Không cần đăng nhập — nhập tên hiển thị của bạn để tham gia phòng Lô Tô này."
        submitLabel="Vào phòng"
      />
    );
  }

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const joinedRaw = await roomService.joinRoom(code, { password: passwordInput });
      const joined = await restoreSavedLobbyStateIfNeeded(joinedRaw);
      setDetail(joined);
      setNeedsPassword(false);
      if (joined.room.status === 'playing') {
        navigate(`/rooms/${joined.room.code}/play`, { replace: true });
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Mật khẩu không đúng.',
        'error'
      );
    }
  };

  if (needsPassword) {
    return (
      <div className="w-full max-w-md mx-auto px-4 py-6 flex-1 min-h-0 flex flex-col justify-center">
        <form
          onSubmit={handlePasswordSubmit}
          className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-5 sm:p-6 space-y-4 shadow-sm"
        >
          <h1 className="font-display text-lg sm:text-xl font-bold">
            Phòng {code.toUpperCase()} yêu cầu mật khẩu
          </h1>
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="Nhập mật khẩu phòng..."
            className="w-full h-10 sm:h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm"
          />
          <button
            type="submit"
            className="w-full min-h-[42px] sm:min-h-[44px] rounded-xl bg-red-700 text-white text-sm font-semibold"
          >
            Vào phòng
          </button>
        </form>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="w-full max-w-7xl mx-auto px-4 py-6 flex-1 min-h-0 flex flex-col justify-center text-center text-sm text-stone-500">
        {t.common.loading}
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="w-full max-w-lg mx-auto px-4 py-6 flex-1 min-h-0 flex flex-col justify-center text-center space-y-4">
        <p className="text-red-700 dark:text-red-400 font-medium">
          {error ?? 'Không tìm thấy phòng.'}
        </p>
        <div>
          <Link
            to="/"
            className="inline-flex items-center min-h-[44px] px-5 rounded-xl bg-red-700 text-white text-sm font-semibold"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    );
  }

  const me = detail.players.find((p) => p.userId === user.id);
  const isHost = Boolean(me?.isHost);
  const canStart = isHost || detail.room.hostId.startsWith('bot_');
  const assignedTicket = isHost ? null : detail.gameState.myTickets[0] ?? null;
  const nonHostPlayers = detail.players.filter((p) => !p.isHost);
  const totalPlayerCount = isHost
    ? Math.max(detail.room.playerCount, detail.players.length)
    : detail.room.playerCount || detail.players.length;
  const totalNonHostCount = Math.max(0, totalPlayerCount - 1);
  const readyTicketCount = totalNonHostCount;
  const botPlayerCount = nonHostPlayers.filter((p) => p.isBot).length;
  const canAddMoreBots =
    isHost &&
    botMode &&
    detail.room.status === 'waiting' &&
    botPlayerCount < MAX_PLAYER_BOTS_PER_ROOM &&
    totalPlayerCount < detail.room.maxPlayers;

  const handleRefreshPlayers = async () => {
    if (refreshingPlayers || (!isHost && detail.room.status === 'waiting')) return;
    setRefreshingPlayers(true);
    try {
      const players = await roomService.listRoomPlayers(detail.room.code);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              players,
              room: { ...prev.room, playerCount: Math.max(prev.room.playerCount, players.length) },
            }
          : prev
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không làm mới được danh sách.',
        'error'
      );
    } finally {
      setRefreshingPlayers(false);
    }
  };

  const handleKick = async (targetUserId: string) => {
    try {
      await roomService.kickPlayer(detail.room.code, targetUserId);
      setDetail((prev) => {
        if (!prev) return prev;
        const nextPlayers = prev.players.filter((p) => p.userId !== targetUserId);
        return {
          ...prev,
          players: nextPlayers,
          room: {
            ...prev.room,
            playerCount: Math.max(1, prev.room.playerCount - 1),
          },
        };
      });
      showToast('Đã mời người chơi rời phòng.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể mời ra.', 'error');
    }
  };

  const handleStart = async () => {
    try {
      await roomService.startMatch(detail.room.code);
      const startedDetail: RoomDetail = {
        ...detail,
        room: { ...detail.room, status: 'playing' },
        gameState: {
          ...detail.gameState,
          status: 'playing',
          calledNumbers: [],
          lastCalledNumber: null,
          eliminatedUserIds: [],
          roundSummary: null,
        },
      };
      navigate(`/rooms/${detail.room.code}/play`, {
        state: { prefetchedRoom: startedDetail },
      });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể bắt đầu ván.',
        'error'
      );
    }
  };

  const handleAddBots = async (count: number) => {
    if (addingBot || count <= 0) return;
    setAddingBot(true);
    try {
      const updated = await roomService.addBotPlayers(detail.room.code, count);
      setDetail(updated);
      const nextBotCount = updated.players.filter((p) => p.isBot && !p.isHost).length;
      showToast(
        `Đã thêm Bot vào phòng (${nextBotCount}/${MAX_PLAYER_BOTS_PER_ROOM} Bot).`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể thêm Bot.', 'error');
    } finally {
      setAddingBot(false);
    }
  };

  const handleCloseRoom = async () => {
    setCloseConfirmOpen(false);
    try {
      await roomService.closeRoom(detail.room.code);
      clearActiveRoomSession();
      showToast('Đã kết thúc phòng chơi.', 'info');
      navigate('/');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể kết thúc phòng.',
        'error'
      );
    }
  };

  const mainMobileTabLabel = isHost ? 'Điều phối' : 'Tờ Lô Tô';

  return (
    <>
      <ConnectionBanner
        visible={connState === 'reconnecting'}
        message={t.play.reconnecting}
      />

      <div className="w-full max-w-[1320px] mx-auto px-2.5 sm:px-5 py-1.5 sm:py-3 flex-1 min-h-0 flex flex-col gap-2 sm:gap-3 overflow-hidden md:overflow-visible">
        {/* Thanh chuyển nhanh 2 tab trên màn hình nhỏ (< md) */}
        <div className="md:hidden shrink-0 grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/70">
          <button
            type="button"
            onClick={() => setMobileTab('main')}
            className={cn(
              'min-h-[32px] px-2 rounded-lg text-[11px] font-semibold truncate',
              mobileTab === 'main'
                ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
                : 'text-stone-600 dark:text-stone-300'
            )}
          >
            {mainMobileTabLabel}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('players')}
            className={cn(
              'min-h-[32px] px-2 rounded-lg text-[11px] font-semibold truncate',
              mobileTab === 'players'
                ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
                : 'text-stone-600 dark:text-stone-300'
            )}
          >
            Phòng ({totalPlayerCount})
          </button>
        </div>

        {isHost ? (
          /* Giao diện Chủ phòng trong sảnh chờ: không chọn tờ Lô Tô, chỉ điều phối & bắt đầu ván */
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_250px] lg:grid-cols-[minmax(0,1fr)_280px] gap-2.5 sm:gap-4 items-stretch md:items-start">
            <div
              className={cn(
                'min-w-0 min-h-0 rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3 sm:p-6 space-y-3 sm:space-y-5 shadow-sm overflow-y-auto md:overflow-visible',
                mobileTab === 'players' && 'hidden md:block'
              )}
            >
              <div className="flex items-start gap-2.5 sm:gap-3">
                <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4 sm:w-6 sm:h-6" />
                </div>
                <div className="space-y-0.5 sm:space-y-1 min-w-0">
                  <h1 className="font-display text-base sm:text-2xl font-bold text-stone-900 dark:text-stone-100">
                    Bảng điều phối Chủ phòng
                  </h1>
                  <p className="text-[11px] sm:text-sm text-stone-600 dark:text-stone-400 leading-snug sm:leading-relaxed">
                    Bạn là Chủ phòng nên sẽ không nhận tờ Lô Tô. Bấm bắt đầu để chọn &amp; hô số trên bảng 1–90.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-3">
                <div className="rounded-xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 p-2 sm:p-3">
                  <div className="text-[10px] sm:text-[11px] text-stone-500 dark:text-stone-400 truncate">
                    Đã nhận tờ
                  </div>
                  <div className="text-sm sm:text-lg font-bold tabular-nums mt-0.5 text-stone-900 dark:text-stone-100">
                    {readyTicketCount} / {totalNonHostCount}
                  </div>
                </div>

                <div className="rounded-xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 p-2 sm:p-3">
                  <div className="text-[10px] sm:text-[11px] text-stone-500 dark:text-stone-400 truncate">
                    Giới hạn KINH
                  </div>
                  <div className="text-sm sm:text-lg font-bold tabular-nums mt-0.5 text-emerald-700 dark:text-emerald-400">
                    {detail.room.maxWinners ?? 200} người
                  </div>
                </div>

                <div className="rounded-xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 p-2 sm:p-3">
                  <div className="text-[10px] sm:text-[11px] text-stone-500 dark:text-stone-400 truncate">
                    Hô số
                  </div>
                  <div className="text-[11px] sm:text-sm font-bold mt-0.5 sm:mt-1 text-stone-900 dark:text-stone-100 truncate">
                    {getCallModeLabel(detail.room.callMode)} · {getSpeedLabel(detail.room.callSpeed)}
                  </div>
                </div>

                <div className="rounded-xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 p-2 sm:p-3">
                  <div className="text-[10px] sm:text-[11px] text-stone-500 dark:text-stone-400 truncate">
                    KINH sai
                  </div>
                  <div className="text-[11px] sm:text-sm font-bold mt-0.5 sm:mt-1 text-stone-900 dark:text-stone-100 truncate">
                    {detail.kickOnFalseKinh ? 'Loại khỏi ván' : 'Cảnh báo'}
                  </div>
                </div>
              </div>

              {botMode && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-2.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200">
                      <Bot className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        Chế độ Bot ({botPlayerCount}/{MAX_PLAYER_BOTS_PER_ROOM} Bot)
                      </span>
                    </div>
                    <p className="text-[10px] sm:text-xs text-emerald-800/80 dark:text-emerald-300/80">
                      Bot nhận tờ riêng, tự dò số bạn hô và báo KINH khi đủ hàng ngang.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      disabled={!canAddMoreBots || addingBot}
                      onClick={() => void handleAddBots(1)}
                      className="min-h-[32px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Thêm 1 Bot</span>
                    </button>

                    {MAX_PLAYER_BOTS_PER_ROOM - botPlayerCount > 1 && (
                      <button
                        type="button"
                        disabled={!canAddMoreBots || addingBot}
                        onClick={() =>
                          void handleAddBots(MAX_PLAYER_BOTS_PER_ROOM - botPlayerCount)
                        }
                        className="min-h-[32px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg border border-emerald-600 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 disabled:opacity-45 text-[11px] sm:text-xs font-semibold whitespace-nowrap"
                      >
                        Thêm đủ {MAX_PLAYER_BOTS_PER_ROOM} Bot
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 border-t border-stone-200 dark:border-stone-800">
                <span className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">
                  {totalNonHostCount === 0
                    ? 'Đang chờ người chơi khác tham gia phòng qua mã mời.'
                    : 'Mọi người chơi vào phòng đã ở trạng thái sẵn sàng.'}
                </span>

                <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setCloseConfirmOpen(true)}
                    className="min-h-[38px] sm:min-h-[42px] px-3 sm:px-4 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
                  >
                    <Power className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    <span>Kết thúc phòng</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleStart()}
                    className="min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current" />
                    <span>{t.room.startGame}</span>
                  </button>
                </div>
              </div>
            </div>

            <div
              className={cn(
                'min-w-0 min-h-0 flex flex-col',
                mobileTab !== 'players' && 'hidden md:block'
              )}
            >
              <RoomPlayersPanel
                room={detail.room}
                players={detail.players}
                currentUserId={user.id}
                isCurrentUserHost={isHost}
                onKickPlayer={(id) => void handleKick(id)}
                onReportPlayer={(id, name) => setReportTarget({ id, name })}
                onCloseRoom={() => setCloseConfirmOpen(true)}
                onRefreshPlayers={() => void handleRefreshPlayers()}
                refreshingPlayers={refreshingPlayers}
              />
            </div>
          </div>
        ) : (
          /* Giao diện 3 cột gọn: hệ thống tự cấp sẵn 1 tờ Lô Tô không trùng cho người chơi */
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[235px_minmax(0,1fr)_225px] lg:grid-cols-[275px_minmax(0,1fr)_270px] gap-2.5 lg:gap-4 items-stretch md:items-start">
            {/* Cột trái: Cụm số vừa gọi + Cụm lịch sử số đã gọi (chỉ hiển thị trên desktop khi đang chờ) */}
            <div className="hidden md:block min-w-0 space-y-3 order-2 md:order-1">
              <LotoBall lastNumber={null} calledCount={0} />
              <NumberBoard calledNumbers={[]} lastNumber={null} />
            </div>

            {/* Cột giữa: Tờ Lô Tô được cấp tự động nằm ngay giữa màn hình */}
            <div
              className={cn(
                'min-w-0 min-h-0 flex flex-col justify-center order-1 md:order-2',
                mobileTab === 'players' && 'hidden md:block'
              )}
            >
              <div className="w-full max-w-[460px] mx-auto space-y-2 sm:space-y-3">
                {assignedTicket && (
                  <LotoTicket
                    ticket={assignedTicket}
                    index={0}
                    calledNumbers={[]}
                    markedNumbers={new Set()}
                    markMode="auto"
                    interactive={false}
                  />
                )}

                <div className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2 sm:p-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] sm:text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    Tự động ghi nhận số được gọi
                  </span>

                  <div className="flex items-center justify-center sm:justify-end gap-2 ml-auto">
                    {canStart ? (
                      <button
                        type="button"
                        onClick={() => void handleStart()}
                        className="min-h-[34px] sm:min-h-[38px] px-3.5 sm:px-4 rounded-lg sm:rounded-xl bg-red-700 hover:bg-red-800 text-white text-[11px] sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current" />
                        <span>{t.room.startGame}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] sm:text-xs font-medium text-emerald-700 dark:text-emerald-400 text-right py-1">
                        Đã cấp tờ riêng · Chờ chủ phòng bắt đầu
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Cột phải: Tên phòng, mã phòng & người chơi (Host vị trí #1) */}
            <div
              className={cn(
                'min-w-0 min-h-0 flex flex-col order-3',
                mobileTab !== 'players' && 'hidden md:block'
              )}
            >
              <RoomPlayersPanel
                room={detail.room}
                players={detail.players}
                currentUserId={user.id}
                isCurrentUserHost={isHost}
                onKickPlayer={(id) => void handleKick(id)}
                onReportPlayer={(id, name) => setReportTarget({ id, name })}
                onCloseRoom={() => setCloseConfirmOpen(true)}
                refreshingPlayers={refreshingPlayers}
              />
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        open={closeConfirmOpen}
        title="Kết thúc phòng chơi?"
        description="Phòng chơi sẽ đóng lại và toàn bộ dữ liệu phòng lưu tạm của người chơi sẽ được xóa ngay lập tức."
        confirmLabel="Kết thúc phòng"
        danger
        onConfirm={() => void handleCloseRoom()}
        onCancel={() => setCloseConfirmOpen(false)}
      />

      <ReportModal
        open={Boolean(reportTarget)}
        targetUserId={reportTarget?.id ?? null}
        targetName={reportTarget?.name ?? ''}
        roomCode={detail.room.code}
        onClose={() => setReportTarget(null)}
      />
    </>
  );
}
