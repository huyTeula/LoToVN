import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  Megaphone,
  Pause,
  Play,
  Settings,
  Shuffle,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { DisplayNamePrompt } from '../components/DisplayNamePrompt';
import { LotoBall } from '../components/LotoBall';
import { LotoTicket } from '../components/LotoTicket';
import {
  ConfirmModal,
  ConnectionBanner,
  ReportModal,
  VictoryModal,
} from '../components/Modals';
import { NumberBoard } from '../components/NumberBoard';
import { RoomPlayersPanel } from '../components/RoomPlayersPanel';
import veData from '../data/ve.json';
import { useSound } from '../hooks/useSound';
import { USE_MOCK, ServiceError, gameHub, gameService, roomService } from '../services';
import { BOT_MODE_CHANGED_EVENT } from '../services/botScript';
import { useApp } from '../store/AppContext';
import type { HubConnectionState, LotoTicket as LotoTicketModel, MarkMode, RoomDetail } from '../types';
import {
  clearActiveRoomSession,
  clearExplicitRoomLeave,
  hasExplicitRoomLeave,
  markExplicitRoomLeave,
  readActiveRoomSessionForUser,
  saveActiveRoomSession,
} from '../utils/activeRoomStorage';
import { cn } from '../utils/cn';
import { getSpeedLabel, getSpeedMs } from '../utils/format';

const VE_MAP = veData as Record<string, string>;

export function PlayPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const {
    user,
    t,
    showToast,
    refreshUser,
    soundEnabled,
    setSoundEnabled,
    voiceEnabled,
    setVoiceEnabled,
    volume,
    setVolume,
    confirmBeforeKinh,
    setConfirmBeforeKinh,
    botMode,
  } = useApp();
  const {
    playCallPing,
    playMarkTick,
    playErrorBuzz,
    playVictoryFanfare,
    speakNumber,
    stopSpeech,
  } = useSound();

  const [detail, setDetail] = useState<RoomDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connState, setConnState] = useState<HubConnectionState>('connected');
  const [manualMarked, setManualMarked] = useState<Set<number>>(new Set());
  const [mobilePanel, setMobilePanel] = useState<'ticket' | 'numbers' | 'players'>('ticket');
  const [showSettings, setShowSettings] = useState(false);
  const [confirmKinhTicketId, setConfirmKinhTicketId] = useState<string | null>(null);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [claimingKinh, setClaimingKinh] = useState(false);
  const [callingManual, setCallingManual] = useState(false);
  const [autoRandomRunning, setAutoRandomRunning] = useState(false);
  const [restoredTicket, setRestoredTicket] = useState<LotoTicketModel | null>(null);
  const [restoredMarkMode, setRestoredMarkMode] = useState<MarkMode | null>(null);
  const [reportTarget, setReportTarget] = useState<{ id: string; name: string } | null>(
    null
  );

  const lastSpokenRef = useRef<number | null>(null);
  const callingLockRef = useRef(false);
  const autoRandomTimerRef = useRef<number | null>(null);
  const userId = user?.id ?? null;

  const loadRoom = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    clearExplicitRoomLeave();
    try {
      const data = await roomService.joinRoom(code);
      setDetail(data);

      const meJoined = data.players.find((p) => p.userId === userId);
      const saved = meJoined?.isHost ? null : readActiveRoomSessionForUser(userId);
      const matchesSaved =
        saved &&
        saved.roomCode === data.room.code &&
        (!saved.matchId || !data.gameState.matchId || saved.matchId === data.gameState.matchId);

      const calledSet = new Set(data.gameState.calledNumbers);
      const mergedMarks = new Set<number>(
        meJoined?.isHost ? [] : data.gameState.myMarkedNumbers
      );
      if (matchesSaved && !meJoined?.isHost) {
        for (const n of saved.markedNumbers) {
          if (calledSet.has(n)) mergedMarks.add(n);
        }
        setRestoredTicket(
          data.gameState.myTickets.length === 0 ? saved.selectedTicket : null
        );
        setRestoredMarkMode(saved.markMode);
      } else {
        setRestoredTicket(null);
        setRestoredMarkMode(null);
      }
      setManualMarked(mergedMarks);

      if (data.room.status === 'finished') {
        clearActiveRoomSession();
      } else if (data.room.status === 'waiting') {
        navigate(`/rooms/${data.room.code}`, { replace: true });
      }
    } catch (err) {
      if (err instanceof ServiceError && err.code === 'ROOM_NOT_FOUND') {
        clearActiveRoomSession();
      }
      setError(err instanceof Error ? err.message : 'Không tải được bàn chơi.');
    } finally {
      setLoading(false);
    }
  }, [code, navigate, userId]);

  useEffect(() => {
    if (!userId) return;
    void loadRoom();
  }, [userId, loadRoom]);

  const announceNumber = useCallback(
    (num: number | null) => {
      if (num === null || lastSpokenRef.current === num) return;
      lastSpokenRef.current = num;
      playCallPing();
      speakNumber(num, VE_MAP[String(num)]);
    },
    [playCallPing, speakNumber]
  );

  useEffect(() => {
    if (!detail || !user) return;
    let active = true;

    void gameHub.connect(detail.room.code, {
      onConnectionStateChange: async (state) => {
        if (!active) return;
        setConnState(state);
        if (state === 'connected' && !hasExplicitRoomLeave(detail.room.code)) {
          try {
            const latest = await roomService.getRoom(detail.room.code);
            if (!active || hasExplicitRoomLeave(latest.room.code)) return;
            const stillInRoom = latest.players.some((p) => p.userId === user.id);
            if (!stillInRoom && latest.room.status !== 'finished') return;
            setDetail(latest);
          } catch {
            // Bỏ qua nếu phòng vừa đóng
          }
        }
      },
      onRoomUpdated: (updated) => {
        if (!active || hasExplicitRoomLeave(updated.room.code)) return;
        const stillInRoom = updated.players.some((p) => p.userId === user.id);
        if (!stillInRoom && updated.room.status !== 'finished') return;

        setDetail((prev) => {
          if (
            prev &&
            updated.room.status !== 'finished' &&
            updated.gameState.myTickets.length === 0 &&
            prev.gameState.myTickets.length > 0
          ) {
            return {
              ...updated,
              gameState: {
                ...updated.gameState,
                myTickets: prev.gameState.myTickets,
              },
            };
          }
          return updated;
        });

        if (updated.room.status === 'finished') {
          setAutoRandomRunning(false);
          clearActiveRoomSession();
        } else if (updated.room.status === 'waiting') {
          setAutoRandomRunning(false);
          navigate(`/rooms/${updated.room.code}`);
        }
      },
      onNumberCalled: (ev) => {
        if (!active || hasExplicitRoomLeave(ev.roomCode)) return;
        setDetail((prev) =>
          prev
            ? {
                ...prev,
                gameState: {
                  ...prev.gameState,
                  calledNumbers: ev.calledNumbers,
                  lastCalledNumber: ev.number,
                },
              }
            : prev
        );
        announceNumber(ev.number);
      },
      onPlayerKinhFailed: (ev) => {
        if (!active) return;
        showToast(
          ev.eliminated
            ? `${ev.displayName} báo KINH sai và bị loại khỏi ván!`
            : `${ev.displayName} báo KINH chưa chính xác!`,
          'warning'
        );
      },
      onRoundEnded: (summary) => {
        if (!active) return;
        setAutoRandomRunning(false);
        stopSpeech();
        playVictoryFanfare();
        clearActiveRoomSession();
        setDetail((prev) =>
          prev
            ? {
                ...prev,
                room: { ...prev.room, status: 'finished' },
                gameState: { ...prev.gameState, status: 'finished', roundSummary: summary },
              }
            : prev
        );
        void refreshUser();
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
      stopSpeech();
      void gameHub.disconnect(detail.room.code);
    };
  }, [
    detail?.room.code,
    user?.id,
    navigate,
    showToast,
    announceNumber,
    stopSpeech,
    playVictoryFanfare,
    refreshUser,
  ]);

  useEffect(() => {
    if (!detail?.room.code || typeof window === 'undefined') return;
    const roomCode = detail.room.code;
    const onBotModeChanged = () => {
      void roomService
        .getRoom(roomCode)
        .then((refreshed) => {
          setDetail(refreshed);
        })
        .catch(() => {
          stopSpeech();
          clearActiveRoomSession();
          navigate('/');
        });
    };
    window.addEventListener(BOT_MODE_CHANGED_EVENT, onBotModeChanged);
    return () => {
      window.removeEventListener(BOT_MODE_CHANGED_EVENT, onBotModeChanged);
    };
  }, [detail?.room.code, navigate, stopSpeech]);

  useEffect(() => {
    if (!detail || !user) return;
    if (detail.room.status === 'finished') {
      clearActiveRoomSession();
      return;
    }
    if (hasExplicitRoomLeave(detail.room.code)) return;

    const activePlayer = detail.players.find((p) => p.userId === user.id);
    if (!activePlayer) return;

    const activeTicket = activePlayer.isHost
      ? null
      : detail.gameState.myTickets[0] ?? restoredTicket;
    saveActiveRoomSession({
      userId: user.id,
      roomCode: detail.room.code,
      matchId: detail.gameState.matchId,
      roomStatus: detail.room.status,
      selectedTicket: activeTicket,
      candidateTickets: activePlayer.isHost ? [] : detail.gameState.candidateTickets,
      markMode: activePlayer.markMode ?? restoredMarkMode ?? 'auto',
      markedNumbers: activePlayer.isHost ? [] : Array.from(manualMarked),
    });
  }, [detail, manualMarked, user, restoredTicket, restoredMarkMode]);

  const stopAutoRandom = useCallback(() => {
    setAutoRandomRunning(false);
    if (autoRandomTimerRef.current !== null) {
      window.clearTimeout(autoRandomTimerRef.current);
      autoRandomTimerRef.current = null;
    }
  }, []);

  const performCallNextNumber = useCallback(
    async (roomCode: string): Promise<'called' | 'stopped' | 'skipped'> => {
      if (callingLockRef.current) return 'skipped';
      callingLockRef.current = true;
      setCallingManual(true);
      try {
        const nextNum = await gameService.callNextNumber(roomCode);
        const updated = await roomService.getRoom(roomCode);
        setDetail(updated);
        if (updated.room.status === 'finished') {
          stopAutoRandom();
          stopSpeech();
          playVictoryFanfare();
          clearActiveRoomSession();
          void refreshUser();
          return 'stopped';
        }
        announceNumber(nextNum);
        if (updated.gameState.calledNumbers.length >= 90) {
          stopAutoRandom();
          return 'stopped';
        }
        return 'called';
      } catch (err) {
        stopAutoRandom();
        showToast(err instanceof Error ? err.message : 'Không thể hô số.', 'error');
        return 'stopped';
      } finally {
        callingLockRef.current = false;
        setCallingManual(false);
      }
    },
    [announceNumber, playVictoryFanfare, refreshUser, showToast, stopAutoRandom, stopSpeech]
  );

  useEffect(() => {
    if (!autoRandomRunning) {
      if (autoRandomTimerRef.current !== null) {
        window.clearTimeout(autoRandomTimerRef.current);
        autoRandomTimerRef.current = null;
      }
      return;
    }

    if (
      !detail ||
      !user ||
      botMode ||
      detail.room.status !== 'playing' ||
      detail.gameState.calledNumbers.length >= 90
    ) {
      setAutoRandomRunning(false);
      return;
    }

    const mePlayer = detail.players.find((p) => p.userId === user.id);
    if (!mePlayer?.isHost) {
      setAutoRandomRunning(false);
      return;
    }

    let cancelled = false;
    const roomCode = detail.room.code;
    const intervalMs = getSpeedMs(detail.room.callSpeed);

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      autoRandomTimerRef.current = window.setTimeout(async () => {
        if (cancelled) return;
        const result = await performCallNextNumber(roomCode);
        if (!cancelled && result !== 'stopped') {
          scheduleNext(intervalMs);
        }
      }, delayMs);
    };

    // Khi vừa bấm bắt đầu ngẫu nhiên, gọi ngay 1 số nếu chưa có lượt gọi nào đang chạy,
    // sau đó giãn cách đúng theo tốc độ hô số đã cài đặt.
    void (async () => {
      if (callingLockRef.current) {
        scheduleNext(intervalMs);
        return;
      }
      const result = await performCallNextNumber(roomCode);
      if (!cancelled && result !== 'stopped') {
        scheduleNext(intervalMs);
      }
    })();

    return () => {
      cancelled = true;
      if (autoRandomTimerRef.current !== null) {
        window.clearTimeout(autoRandomTimerRef.current);
        autoRandomTimerRef.current = null;
      }
    };
  }, [
    autoRandomRunning,
    botMode,
    detail?.room.code,
    detail?.room.callSpeed,
    detail?.room.status,
    user?.id,
    performCallNextNumber,
  ]);

  if (!user) {
    return (
      <DisplayNamePrompt
        title={`Vào ván Lô Tô ${code.toUpperCase()}`}
        description="Không cần đăng nhập — nhập tên hiển thị để tham gia ngay bàn chơi này."
        submitLabel="Vào chơi"
      />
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
          {error ?? 'Không tải được bàn chơi.'}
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
  const currentTicket = isHost ? null : detail.gameState.myTickets[0] ?? restoredTicket;
  const calledNumbers = detail.gameState.calledNumbers;
  const lastNumber = detail.gameState.lastCalledNumber;
  const isEliminated =
    !isHost &&
    (detail.gameState.eliminatedUserIds.includes(user.id) || Boolean(me?.isEliminated));
  const markMode = me?.markMode ?? restoredMarkMode ?? 'auto';
  const ballEmptyMessage = isHost
    ? autoRandomRunning
      ? `Đang chọn số ngẫu nhiên theo tốc độ ${getSpeedLabel(detail.room.callSpeed)}...`
      : detail.room.callMode === 'manual'
      ? 'Chủ phòng nhấp chọn số trên bảng 1–90 hoặc bấm Chọn ngẫu nhiên.'
      : 'Bấm Chọn ngẫu nhiên để tự quay số hoặc nhấp chọn số trực tiếp.'
    : 'Đang chờ chủ phòng chọn số...';

  const handleMarkModeChange = async (nextMode: MarkMode) => {
    if (nextMode === markMode) return;
    if (nextMode === 'manual' && currentTicket) {
      const calledSet = new Set(calledNumbers);
      const existingCalledOnTicket = currentTicket.grid
        .flat()
        .filter((n): n is number => n !== null && calledSet.has(n));
      if (existingCalledOnTicket.length > 0 && manualMarked.size === 0) {
        const merged = new Set(existingCalledOnTicket);
        setManualMarked(merged);
        void gameService.syncMarkedNumbers(detail.room.code, Array.from(merged));
      }
    }
    setRestoredMarkMode(nextMode);
    try {
      const updated = await roomService.updateSetup(detail.room.code, {
        ticketCount: 1,
        markMode: nextMode,
      });
      setDetail(updated);
    } catch {
      // Nếu máy chủ không cho đổi setup khi đang chơi vẫn giữ thiết lập cục bộ trên máy người chơi
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              players: prev.players.map((p) =>
                p.userId === user.id ? { ...p, markMode: nextMode } : p
              ),
            }
          : prev
      );
    }
  };

  const handleManualMark = (num: number) => {
    setManualMarked((prev) => {
      const next = new Set(prev);
      if (next.has(num)) {
        next.delete(num);
      } else {
        next.add(num);
        playMarkTick();
      }
      void gameService.syncMarkedNumbers(detail.room.code, Array.from(next));
      return next;
    });
  };

  const handleWrongTap = () => {
    playErrorBuzz();
    showToast(t.play.wrongTapToast, 'warning');
  };

  const executeClaimKinh = async (ticketId: string) => {
    setConfirmKinhTicketId(null);
    if (claimingKinh || isEliminated) return;
    setClaimingKinh(true);
    try {
      const res = await gameService.claimKinh(detail.room.code, { ticketId });
      if (res.valid) {
        stopSpeech();
        playVictoryFanfare();
        clearActiveRoomSession();
        const updated = await roomService.getRoom(detail.room.code);
        setDetail(updated);
        void refreshUser();
      } else {
        playErrorBuzz();
        showToast(
          res.eliminated
            ? 'Báo KINH chưa chính xác! Bạn bị loại khỏi ván này.'
            : res.reason || 'Chưa đủ 5 số trên cùng một hàng.',
          'error'
        );
        const updated = await roomService.getRoom(detail.room.code);
        setDetail(updated);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi báo KINH.', 'error');
    } finally {
      setClaimingKinh(false);
    }
  };

  const handleKinhClick = () => {
    if (!currentTicket || isEliminated || detail.room.status !== 'playing') return;
    if (confirmBeforeKinh) {
      setConfirmKinhTicketId(currentTicket.id);
    } else {
      void executeClaimKinh(currentTicket.id);
    }
  };

  const handlePickNumber = async (num: number) => {
    if (
      autoRandomRunning ||
      callingLockRef.current ||
      callingManual ||
      !isHost ||
      detail.room.status !== 'playing'
    ) {
      return;
    }
    callingLockRef.current = true;
    setCallingManual(true);
    try {
      const calledNum = await gameService.callNumber(detail.room.code, num);
      const updated = await roomService.getRoom(detail.room.code);
      setDetail(updated);
      if (updated.room.status === 'finished') {
        stopAutoRandom();
        stopSpeech();
        playVictoryFanfare();
        clearActiveRoomSession();
        void refreshUser();
      } else {
        announceNumber(calledNum);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể chọn số này.', 'error');
    } finally {
      callingLockRef.current = false;
      setCallingManual(false);
    }
  };

  const handleManualCallNext = async () => {
    if (
      autoRandomRunning ||
      callingLockRef.current ||
      callingManual ||
      !isHost ||
      detail.room.status !== 'playing'
    ) {
      return;
    }
    await performCallNextNumber(detail.room.code);
  };

  const handleToggleAutoRandom = () => {
    if (!isHost || detail.room.status !== 'playing' || botMode) return;
    if (autoRandomRunning) {
      stopAutoRandom();
      showToast('Đã tạm dừng chọn số ngẫu nhiên. Bạn có thể tự chọn số.', 'info');
    } else {
      if (calledNumbers.length >= 90) {
        showToast('Đã gọi hết toàn bộ 90 số.', 'info');
        return;
      }
      setAutoRandomRunning(true);
    }
  };

  const handleNewRound = async () => {
    stopAutoRandom();
    try {
      await gameService.resetForNewRound(detail.room.code);
      navigate(`/rooms/${detail.room.code}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tạo ván mới.', 'error');
    }
  };

  const handleLeave = async () => {
    stopAutoRandom();
    markExplicitRoomLeave(detail.room.code);
    await roomService.leaveRoom(detail.room.code);
    navigate('/');
  };

  const handleCloseRoom = async () => {
    stopAutoRandom();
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

  return (
    <>
      <ConnectionBanner
        visible={connState === 'reconnecting' || connState === 'disconnected'}
        message={t.play.reconnecting}
      />

      <div className="w-full max-w-[1320px] mx-auto px-2.5 sm:px-5 py-1.5 sm:py-3 flex-1 min-h-0 flex flex-col gap-1.5 sm:gap-3 overflow-hidden md:overflow-visible">
        {isEliminated && (
          <div
            role="alert"
            className="shrink-0 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-2 sm:p-3 flex items-center gap-2 text-[11px] sm:text-sm text-red-800 dark:text-red-300 font-medium"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{t.play.eliminatedBanner}</span>
          </div>
        )}

        {isHost ? (
          <>
            {/* Tab chuyển đổi trên điện thoại nhỏ cho Chủ phòng (chỉ gồm Bảng chọn số & Phòng) */}
            <div className="md:hidden shrink-0 grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/70">
              <button
                type="button"
                onClick={() => setMobilePanel('numbers')}
                className={cn(
                  'min-h-[30px] px-2 rounded-lg text-[11px] font-semibold truncate',
                  mobilePanel !== 'players'
                    ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
                    : 'text-stone-600 dark:text-stone-300'
                )}
              >
                Bảng chọn số ({calledNumbers.length}/90)
              </button>
              <button
                type="button"
                onClick={() => setMobilePanel('players')}
                className={cn(
                  'min-h-[30px] px-2 rounded-lg text-[11px] font-semibold truncate',
                  mobilePanel === 'players'
                    ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
                    : 'text-stone-600 dark:text-stone-300'
                )}
              >
                Phòng ({detail.players.length})
              </button>
            </div>

            {/* Giao diện Chủ phòng điều phối & chọn số (không có tờ Lô Tô) */}
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_250px] lg:grid-cols-[minmax(0,1fr)_280px] gap-2 sm:gap-3 lg:gap-4 items-stretch md:items-start">
              <div
                className={cn(
                  'min-w-0 min-h-0 flex flex-col gap-1.5 sm:gap-3',
                  mobilePanel === 'players' && 'hidden md:flex'
                )}
              >
                <LotoBall
                  lastNumber={lastNumber}
                  calledCount={calledNumbers.length}
                  emptyMessage={ballEmptyMessage}
                />

                <div className="shrink-0 rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-1.5 sm:p-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setVoiceEnabled(!voiceEnabled)}
                      className={cn(
                        'w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl border flex items-center justify-center transition-colors',
                        voiceEnabled
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                          : 'border-stone-300 dark:border-stone-700 text-stone-500'
                      )}
                      aria-label={voiceEnabled ? t.play.voiceOn : t.play.voiceOff}
                    >
                      {voiceEnabled ? (
                        <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowSettings((v) => !v)}
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl border border-stone-300 dark:border-stone-700 flex items-center justify-center hover:bg-stone-100 dark:hover:bg-stone-800"
                      aria-label="Cài đặt âm thanh"
                    >
                      <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </button>

                    <span className="text-[11px] sm:text-xs font-medium text-stone-500 dark:text-stone-400 px-1 truncate">
                      {autoRandomRunning
                        ? `Đang quay ngẫu nhiên · ${getSpeedLabel(detail.room.callSpeed)}`
                        : 'Chủ phòng · Chọn & hô số'}
                    </span>
                  </div>

                  {detail.room.status === 'playing' && !botMode ? (
                    <div className="flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={handleToggleAutoRandom}
                        disabled={calledNumbers.length >= 90 && !autoRandomRunning}
                        className={cn(
                          'min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-4 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-45',
                          autoRandomRunning
                            ? 'bg-amber-500 hover:bg-amber-600 text-stone-950'
                            : 'bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white dark:text-stone-900 text-white'
                        )}
                      >
                        {autoRandomRunning ? (
                          <>
                            <Pause className="w-3.5 h-3.5" />
                            <span>Tạm dừng</span>
                          </>
                        ) : (
                          <>
                            {calledNumbers.length > 0 ? (
                              <Play className="w-3.5 h-3.5 fill-current" />
                            ) : (
                              <Shuffle className="w-3.5 h-3.5" />
                            )}
                            <span>Chọn ngẫu nhiên</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    detail.room.callMode === 'manual' &&
                    detail.room.status === 'playing' && (
                      <button
                        type="button"
                        onClick={() => void handleManualCallNext()}
                        disabled={callingManual}
                        className="min-h-[32px] sm:min-h-[38px] px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-stone-900 dark:bg-stone-100 dark:text-stone-900 text-white text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ml-auto disabled:opacity-45"
                      >
                        <Megaphone className="w-3.5 h-3.5" />
                        <span>Ngẫu nhiên</span>
                      </button>
                    )
                  )}
                </div>

                {showSettings && (
                  <div
                    className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4 md:static md:inset-auto md:z-auto md:bg-transparent md:p-0 md:block"
                    onClick={() => setShowSettings(false)}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-sm md:max-w-none rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-3 space-y-2.5 text-xs shadow-lg md:shadow-sm"
                    >
                      <div className="flex items-center justify-between md:hidden">
                        <span className="font-bold text-sm">Cài đặt âm thanh</span>
                        <button
                          type="button"
                          onClick={() => setShowSettings(false)}
                          className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-stone-100 dark:hover:bg-stone-800"
                          aria-label="Đóng cài đặt"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={soundEnabled}
                            onChange={(e) => setSoundEnabled(e.target.checked)}
                            className="w-4 h-4 accent-red-700"
                          />
                          <span>{t.play.soundOn}</span>
                        </label>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-stone-500 shrink-0">
                          Âm lượng ({Math.round(volume * 100)}%)
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={volume}
                          onChange={(e) => setVolume(Number(e.target.value))}
                          className="flex-1 accent-red-700"
                        />
                        {USE_MOCK && gameHub.simulateReconnect && (
                          <button
                            type="button"
                            onClick={() => gameHub.simulateReconnect?.()}
                            className="px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 font-medium inline-flex items-center gap-1 shrink-0"
                          >
                            <Wifi className="w-3.5 h-3.5" />
                            <span>Test mạng</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <NumberBoard
                  calledNumbers={calledNumbers}
                  lastNumber={lastNumber}
                  canPickNumber={detail.room.status === 'playing'}
                  pickingDisabled={callingManual || autoRandomRunning}
                  lockedHint={
                    autoRandomRunning
                      ? 'Đang quay số ngẫu nhiên — bấm Tạm dừng để tự nhấp chọn số.'
                      : undefined
                  }
                  size="large"
                  onPickNumber={(num) => void handlePickNumber(num)}
                />
              </div>

              <div
                className={cn(
                  'min-w-0 min-h-0 flex flex-col',
                  mobilePanel !== 'players' && 'hidden md:block'
                )}
              >
                <RoomPlayersPanel
                  room={detail.room}
                  players={detail.players}
                  currentUserId={user.id}
                  isCurrentUserHost
                  onReportPlayer={(id, name) => setReportTarget({ id, name })}
                  onCloseRoom={() => setCloseConfirmOpen(true)}
                />
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Tab chuyển đổi chỉ hiển thị trên điện thoại nhỏ (< 768px) cho người chơi */}
            <div className="md:hidden shrink-0 grid grid-cols-3 gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/70">
              <button
                type="button"
                onClick={() => setMobilePanel('ticket')}
                className={cn(
                  'min-h-[30px] px-1 rounded-lg text-[11px] font-semibold truncate',
                  mobilePanel === 'ticket'
                    ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
                    : 'text-stone-600 dark:text-stone-300'
                )}
              >
                Tờ Lô Tô
              </button>
              <button
                type="button"
                onClick={() => setMobilePanel('numbers')}
                className={cn(
                  'min-h-[30px] px-1 rounded-lg text-[11px] font-semibold truncate',
                  mobilePanel === 'numbers'
                    ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
                    : 'text-stone-600 dark:text-stone-300'
                )}
              >
                Bảng số ({calledNumbers.length})
              </button>
              <button
                type="button"
                onClick={() => setMobilePanel('players')}
                className={cn(
                  'min-h-[30px] px-1 rounded-lg text-[11px] font-semibold truncate',
                  mobilePanel === 'players'
                    ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
                    : 'text-stone-600 dark:text-stone-300'
                )}
              >
                Phòng ({detail.players.length})
              </button>
            </div>

            {/* Bố cục 3 cột gọn cho người chơi: Trái (Số vừa gọi + Bảng số 1-90) | Giữa (Tờ Lô Tô) | Phải (Phòng & Người chơi) */}
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[235px_minmax(0,1fr)_225px] lg:grid-cols-[275px_minmax(0,1fr)_270px] gap-2 sm:gap-3 lg:gap-4 items-stretch md:items-start">
              {/* Cột 1: Cụm số vừa gọi + Cụm bảng số 1-90 */}
              <div
                className={cn(
                  'min-w-0 min-h-0 flex flex-col gap-2 sm:gap-3',
                  mobilePanel !== 'numbers' && 'hidden md:flex'
                )}
              >
                <LotoBall
                  lastNumber={lastNumber}
                  calledCount={calledNumbers.length}
                  emptyMessage={ballEmptyMessage}
                />
                <NumberBoard calledNumbers={calledNumbers} lastNumber={lastNumber} />
              </div>

              {/* Cột 2 (Giữa màn hình): Tờ Lô Tô đã chọn + nút KINH */}
              <div
                className={cn(
                  'min-w-0 min-h-0 flex flex-col justify-between md:justify-start gap-1.5 sm:gap-3',
                  mobilePanel !== 'ticket' && 'hidden md:flex'
                )}
              >
                <div className="md:hidden shrink-0">
                  <LotoBall
                    lastNumber={lastNumber}
                    calledCount={calledNumbers.length}
                    emptyMessage={ballEmptyMessage}
                  />
                </div>

                <div className="w-full max-w-[460px] mx-auto space-y-1.5 sm:space-y-3 my-auto md:my-0">
                  {currentTicket && (
                    <LotoTicket
                      ticket={currentTicket}
                      index={0}
                      calledNumbers={calledNumbers}
                      markedNumbers={manualMarked}
                      markMode={markMode}
                      onManualMark={handleManualMark}
                      onWrongTap={handleWrongTap}
                    />
                  )}

                  <div className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-1.5 sm:p-2.5 shadow-sm flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap w-full md:w-auto justify-between md:justify-start">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setVoiceEnabled(!voiceEnabled)}
                          className={cn(
                            'w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl border flex items-center justify-center transition-colors',
                            voiceEnabled
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                              : 'border-stone-300 dark:border-stone-700 text-stone-500'
                          )}
                          aria-label={voiceEnabled ? t.play.voiceOn : t.play.voiceOff}
                        >
                          {voiceEnabled ? (
                            <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                          ) : (
                            <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setShowSettings((v) => !v)}
                          className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl border border-stone-300 dark:border-stone-700 flex items-center justify-center hover:bg-stone-100 dark:hover:bg-stone-800"
                          aria-label="Cài đặt âm thanh"
                        >
                          <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </button>
                      </div>

                      <div
                        className="grid grid-cols-2 p-0.5 rounded-lg bg-stone-100 dark:bg-stone-900"
                        role="group"
                        aria-label="Chế độ đánh dấu số"
                      >
                        <button
                          type="button"
                          onClick={() => void handleMarkModeChange('auto')}
                          className={cn(
                            'min-h-[28px] sm:min-h-[30px] px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap',
                            markMode === 'auto'
                              ? 'bg-white dark:bg-stone-800 shadow-xs text-stone-900 dark:text-white'
                              : 'text-stone-500'
                          )}
                        >
                          Tự động
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMarkModeChange('manual')}
                          className={cn(
                            'min-h-[28px] sm:min-h-[30px] px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap',
                            markMode === 'manual'
                              ? 'bg-white dark:bg-stone-800 shadow-xs text-stone-900 dark:text-white'
                              : 'text-stone-500'
                          )}
                        >
                          Thủ công
                        </button>
                      </div>
                    </div>

                    <div className="hidden md:flex items-center gap-1.5 sm:gap-2 ml-auto">
                      <button
                        type="button"
                        disabled={isEliminated || detail.room.status !== 'playing' || claimingKinh}
                        onClick={handleKinhClick}
                        className="inline-flex min-h-[40px] px-6 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-45 text-stone-950 font-extrabold text-sm tracking-wide items-center gap-1.5 shadow-sm transition-colors"
                      >
                        <Bell className="w-4 h-4" />
                        <span>{claimingKinh ? 'Đang kiểm tra...' : t.play.kinhButton}</span>
                      </button>
                    </div>
                  </div>

                  {showSettings && (
                    <div
                      className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4 md:static md:inset-auto md:z-auto md:bg-transparent md:p-0 md:block"
                      onClick={() => setShowSettings(false)}
                    >
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-sm md:max-w-none rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-3 space-y-2.5 text-xs shadow-lg md:shadow-sm"
                      >
                        <div className="flex items-center justify-between md:hidden">
                          <span className="font-bold text-sm">Cài đặt bàn chơi</span>
                          <button
                            type="button"
                            onClick={() => setShowSettings(false)}
                            className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-stone-100 dark:hover:bg-stone-800"
                            aria-label="Đóng cài đặt"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={soundEnabled}
                              onChange={(e) => setSoundEnabled(e.target.checked)}
                              className="w-4 h-4 accent-red-700"
                            />
                            <span>{t.play.soundOn}</span>
                          </label>

                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={confirmBeforeKinh}
                              onChange={(e) => setConfirmBeforeKinh(e.target.checked)}
                              className="w-4 h-4 accent-red-700"
                            />
                            <span>{t.play.confirmKinhToggle}</span>
                          </label>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="text-stone-500 shrink-0">
                            Âm lượng ({Math.round(volume * 100)}%)
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={volume}
                            onChange={(e) => setVolume(Number(e.target.value))}
                            className="flex-1 accent-red-700"
                          />
                          {USE_MOCK && gameHub.simulateReconnect && (
                            <button
                              type="button"
                              onClick={() => gameHub.simulateReconnect?.()}
                              className="px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 font-medium inline-flex items-center gap-1 shrink-0"
                            >
                              <Wifi className="w-3.5 h-3.5" />
                              <span>Test mạng</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Cột 3 (Bên phải): Tên phòng, mã phòng & người chơi cùng phòng (Host vị trí #1) */}
              <div
                className={cn(
                  'min-w-0 min-h-0 flex flex-col',
                  mobilePanel !== 'players' && 'hidden md:block'
                )}
              >
                <RoomPlayersPanel
                  room={detail.room}
                  players={detail.players}
                  currentUserId={user.id}
                  isCurrentUserHost={false}
                  onReportPlayer={(id, name) => setReportTarget({ id, name })}
                  onCloseRoom={() => setCloseConfirmOpen(true)}
                />
              </div>
            </div>

            {/* Nút KINH cố định dưới đáy cột flex trên mobile (< 768px) — không che nội dung */}
            <div className="md:hidden shrink-0 pt-0.5">
              <button
                type="button"
                disabled={isEliminated || detail.room.status !== 'playing' || claimingKinh}
                onClick={handleKinhClick}
                className="w-full h-10 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-45 text-stone-950 font-extrabold text-sm tracking-wide inline-flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Bell className="w-4 h-4" />
                <span>{claimingKinh ? 'Đang kiểm tra...' : t.play.kinhButton}</span>
              </button>
            </div>
          </>
        )}
      </div>

      <ConfirmModal
        open={Boolean(confirmKinhTicketId)}
        title={t.play.confirmKinhTitle}
        description={t.play.confirmKinhBody}
        confirmLabel="Báo KINH ngay"
        onConfirm={() => {
          if (confirmKinhTicketId) {
            void executeClaimKinh(confirmKinhTicketId);
          }
        }}
        onCancel={() => setConfirmKinhTicketId(null)}
      />

      <ConfirmModal
        open={closeConfirmOpen}
        title="Kết thúc phòng chơi?"
        description="Phòng chơi sẽ đóng lại và toàn bộ dữ liệu phòng lưu tạm của người chơi sẽ được xóa ngay lập tức."
        confirmLabel="Kết thúc phòng"
        danger
        onConfirm={() => void handleCloseRoom()}
        onCancel={() => setCloseConfirmOpen(false)}
      />

      <VictoryModal
        summary={detail.gameState.roundSummary}
        isHost={isHost}
        isBotHost={detail.room.hostId.startsWith('bot_')}
        onNewRound={() => void handleNewRound()}
        onCloseRoom={() => void handleCloseRoom()}
        onLeaveRoom={() => void handleLeave()}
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
