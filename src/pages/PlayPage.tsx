import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Award,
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
import { checkRowWin } from '../game/rules';
import { useSound } from '../hooks/useSound';
import {
  USE_MOCK,
  ServiceError,
  gameHub,
  gameService,
  isFirebaseConfigured,
  roomService,
} from '../services';
import { BOT_MODE_CHANGED_EVENT } from '../services/botScript';
import {
  getRoomRosterFirestore,
  processKinhClaimAsHostFirestore,
  subscribeMyClaimFirestore,
  subscribeRoomClaimsHostFirestore,
} from '../services/firebaseRoomStore';
import { useApp } from '../store/AppContext';
import type { HubConnectionState, LotoTicket as LotoTicketModel, RoomDetail } from '../types';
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
import { mergeRoomLiteUpdate } from '../utils/roomDetailMerge';

const VE_MAP = veData as Record<string, string>;

export function PlayPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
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
  const [refreshingPlayers, setRefreshingPlayers] = useState(false);
  const [victoryModalOpen, setVictoryModalOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ id: string; name: string } | null>(
    null
  );

  const lastSpokenRef = useRef<number | null>(null);
  const callingLockRef = useRef(false);
  const claimingKinhRef = useRef(false);
  const autoClaimedKeyRef = useRef<string | null>(null);
  const roundEndedKeyRef = useRef<string | null>(null);
  const autoRandomTimerRef = useRef<number | null>(null);
  const refreshingPlayersRef = useRef(false);
  const loadedRosterKeyRef = useRef<string | null>(null);
  const processingClaimIdsRef = useRef<Set<string>>(new Set());
  const myClaimUnsubRef = useRef<(() => void) | null>(null);
  const detailRef = useRef<RoomDetail | null>(null);
  const userId = user?.id ?? null;

  useEffect(() => {
    return () => {
      myClaimUnsubRef.current?.();
      myClaimUnsubRef.current = null;
    };
  }, []);

  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);

  const stopAutoRandom = useCallback(() => {
    setAutoRandomRunning(false);
    if (autoRandomTimerRef.current !== null) {
      window.clearTimeout(autoRandomTimerRef.current);
      autoRandomTimerRef.current = null;
    }
  }, []);

  const markRoundEndedLocally = useCallback(
    (roomCode: string, matchId: string | null | undefined, summary: RoomDetail['gameState']['roundSummary']) => {
      stopAutoRandom();
      stopSpeech();
      clearActiveRoomSession();
      const key = `${roomCode.toUpperCase()}_${matchId ?? summary?.matchId ?? 'round'}`;
      if (roundEndedKeyRef.current !== key) {
        roundEndedKeyRef.current = key;
        playVictoryFanfare();
        void refreshUser();
      }
      setVictoryModalOpen(true);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              room: { ...prev.room, status: 'finished' },
              gameState: {
                ...prev.gameState,
                status: 'finished',
                roundSummary: summary ?? prev.gameState.roundSummary,
              },
            }
          : prev
      );
    },
    [playVictoryFanfare, refreshUser, stopAutoRandom, stopSpeech]
  );

  const loadRoom = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    clearExplicitRoomLeave();
    try {
      const navState = location.state as { prefetchedRoom?: RoomDetail } | null;
      const prefetched = navState?.prefetchedRoom;
      const normalized = code.trim().toUpperCase();
      const canUsePrefetched = Boolean(
        prefetched &&
          prefetched.room.code.toUpperCase() === normalized &&
          prefetched.players.some((p) => p.userId === userId)
      );
      const data = canUsePrefetched && prefetched
        ? prefetched
        : await roomService.joinRoom(code);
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
      } else {
        setRestoredTicket(null);
      }
      setManualMarked(mergedMarks);

      const alreadyWonOnLoad = Boolean(
        !meJoined?.isHost &&
          data.gameState.roundSummary?.winners.some((w) => w.userId === userId) &&
          (!data.gameState.matchId ||
            !data.gameState.roundSummary.matchId ||
            data.gameState.roundSummary.matchId === data.gameState.matchId)
      );

      if (data.room.status === 'finished') {
        clearActiveRoomSession();
        setVictoryModalOpen(true);
      } else if (data.room.status === 'waiting') {
        setVictoryModalOpen(false);
        navigate(`/rooms/${data.room.code}`, { replace: true });
      } else if (alreadyWonOnLoad) {
        setVictoryModalOpen(true);
      } else {
        setVictoryModalOpen(false);
      }
    } catch (err) {
      if (err instanceof ServiceError && err.code === 'ROOM_NOT_FOUND') {
        clearActiveRoomSession();
      }
      setError(err instanceof Error ? err.message : 'Không tải được bàn chơi.');
    } finally {
      setLoading(false);
    }
  }, [code, location.state, navigate, userId]);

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
      onConnectionStateChange: (state) => {
        if (!active) return;
        setConnState(state);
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
          stopAutoRandom();
          clearActiveRoomSession();
        } else if (updated.room.status === 'waiting') {
          stopAutoRandom();
          navigate(`/rooms/${updated.room.code}`);
        }
      },
      onRoomLiteUpdated: (lite) => {
        if (!active || hasExplicitRoomLeave(lite.room.code)) return;
        setDetail((prev) => (prev ? mergeRoomLiteUpdate(prev, lite) : prev));
        if (lite.room.status === 'finished') {
          stopAutoRandom();
          clearActiveRoomSession();
        } else if (lite.room.status === 'waiting') {
          stopAutoRandom();
          navigate(`/rooms/${lite.room.code}`);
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
      onWinnersAdded: (newWinners, summary) => {
        if (!active) return;
        setDetail((prev) =>
          prev
            ? {
                ...prev,
                gameState: {
                  ...prev.gameState,
                  roundSummary: summary,
                },
              }
            : prev
        );
        playVictoryFanfare();
        const meWonNow = newWinners.some((w) => w.userId === user.id);
        if (meWonNow) {
          void refreshUser();
          setVictoryModalOpen(true);
          return;
        }
        const names = newWinners.map((w) => w.displayName).join(', ');
        showToast(
          `${names} vừa báo KINH! Phòng chơi vẫn tiếp tục bình thường.`,
          'success'
        );
      },
      onRoundEnded: (summary) => {
        if (!active) return;
        markRoundEndedLocally(summary.roomCode, summary.matchId, summary);
      },
      onKicked: (reason) => {
        if (!active) return;
        stopAutoRandom();
        clearActiveRoomSession();
        showToast(reason || 'Bạn đã bị mời khỏi phòng.', 'warning');
        navigate('/');
      },
      onRoomClosed: (reason) => {
        if (!active) return;
        stopAutoRandom();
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
    stopAutoRandom,
    markRoundEndedLocally,
  ]);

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
          stopSpeech();
          clearActiveRoomSession();
          navigate('/');
        });
    };
    window.addEventListener(BOT_MODE_CHANGED_EVENT, onBotModeChanged);
    return () => {
      window.removeEventListener(BOT_MODE_CHANGED_EVENT, onBotModeChanged);
    };
  }, [detail?.room.code, detail?.room.hostId, navigate, stopSpeech]);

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
      markMode: 'auto',
      markedNumbers: activePlayer.isHost ? [] : Array.from(manualMarked),
    });
  }, [detail, manualMarked, user, restoredTicket]);

  const performCallNextNumber = useCallback(
    async (roomCode: string): Promise<'called' | 'stopped' | 'skipped'> => {
      if (detailRef.current?.room.status !== 'playing') {
        stopAutoRandom();
        return 'stopped';
      }
      if (callingLockRef.current) return 'skipped';
      callingLockRef.current = true;
      setCallingManual(true);
      try {
        const nextNum = await gameService.callNextNumber(roomCode);
        const current = detailRef.current;
        const isFinished = current?.room.status === 'finished';
        const prevCalled = current?.gameState.calledNumbers ?? [];
        const nextCalled = prevCalled.includes(nextNum)
          ? prevCalled
          : [...prevCalled, nextNum];
        const nextCalledLength = nextCalled.length;

        setDetail((prev) => {
          if (!prev) return prev;
          const alreadyHas = prev.gameState.calledNumbers.includes(nextNum);
          const mergedCalled = alreadyHas
            ? prev.gameState.calledNumbers
            : [...prev.gameState.calledNumbers, nextNum];
          return {
            ...prev,
            gameState: {
              ...prev.gameState,
              calledNumbers: mergedCalled,
              lastCalledNumber: nextNum,
            },
          };
        });
        if (isFinished) {
          stopAutoRandom();
          return 'stopped';
        }
        if (
          botMode &&
          (!isFirebaseConfigured || current?.room.hostId.startsWith('bot_'))
        ) {
          const refreshed = await roomService.getRoom(roomCode);
          if (refreshed.room.status === 'finished' && refreshed.gameState.roundSummary) {
            markRoundEndedLocally(
              roomCode,
              refreshed.gameState.matchId,
              refreshed.gameState.roundSummary
            );
            return 'stopped';
          }
        }
        announceNumber(nextNum);
        if (nextCalledLength >= 90) {
          stopAutoRandom();
          return 'stopped';
        }
        return 'called';
      } catch (err) {
        stopAutoRandom();
        if (err instanceof ServiceError && err.code === 'INVALID_STATE') {
          showToast('Ván đấu đã kết thúc.', 'info');
        } else {
          showToast(err instanceof Error ? err.message : 'Không thể hô số.', 'error');
        }
        return 'stopped';
      } finally {
        callingLockRef.current = false;
        setCallingManual(false);
      }
    },
    [announceNumber, botMode, markRoundEndedLocally, showToast, stopAutoRandom]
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
        if (cancelled || detailRef.current?.room.status !== 'playing') {
          stopAutoRandom();
          return;
        }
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
    stopAutoRandom,
  ]);

  const executeClaimKinh = useCallback(
    async (ticketId: string) => {
      setConfirmKinhTicketId(null);
      const current = detailRef.current;
      if (!current || !userId) return;
      const meCurrent = current.players.find((p) => p.userId === userId);
      const eliminatedNow =
        !meCurrent?.isHost &&
        (current.gameState.eliminatedUserIds.includes(userId) ||
          Boolean(meCurrent?.isEliminated));
      if (
        claimingKinhRef.current ||
        eliminatedNow ||
        current.room.status !== 'playing'
      ) {
        return;
      }
      claimingKinhRef.current = true;
      setClaimingKinh(true);
      const authoritativeTicketId = current.gameState.myTickets[0]?.id ?? ticketId;
      try {
        const res = await gameService.claimKinh(current.room.code, {
          ticketId: authoritativeTicketId,
        });
        if (res.valid) {
          playVictoryFanfare();
          void refreshUser();
          const maxWinners = current.room.maxWinners ?? 200;
          if (res.summary && res.summary.winners.length >= maxWinners) {
            markRoundEndedLocally(
              current.room.code,
              current.gameState.matchId,
              res.summary
            );
            showToast(
              `Chúc mừng bạn đã KINH! Phòng đã đủ ${maxWinners} người thắng nên ván đấu kết thúc.`,
              'success'
            );
          } else {
            if (res.summary) {
              setDetail((prev) =>
                prev
                  ? {
                      ...prev,
                      gameState: {
                        ...prev.gameState,
                        roundSummary: res.summary ?? prev.gameState.roundSummary,
                      },
                    }
                  : prev
              );
            }
            setVictoryModalOpen(true);
            showToast(
              res.summary && maxWinners < 200
                ? `Chúc mừng bạn đã KINH! (${res.summary.winners.length}/${maxWinners}) Có thể thu gọn hoặc mở lại trình chủ phòng.`
                : 'Chúc mừng bạn đã KINH! Có thể thu gọn hoặc mở lại trình chủ phòng.',
              'success'
            );
          }
        } else if (res.pending) {
          showToast(
            res.reason || 'Đã gửi báo KINH tới chủ phòng để xác nhận...',
            'info'
          );
          const matchId = current.gameState.matchId;
          if (isFirebaseConfigured && matchId && !current.room.hostId.startsWith('bot_')) {
            myClaimUnsubRef.current?.();
            myClaimUnsubRef.current = subscribeMyClaimFirestore(
              current.room.code,
              userId,
              matchId,
              {
                onResolved: (claim) => {
                  myClaimUnsubRef.current?.();
                  myClaimUnsubRef.current = null;
                  if (claim.status === 'approved') {
                    playVictoryFanfare();
                    void refreshUser();
                    setVictoryModalOpen(true);
                    showToast(
                      'Chúc mừng bạn đã KINH! Chủ phòng đã xác nhận tờ vé hợp lệ.',
                      'success'
                    );
                  } else if (claim.status === 'eliminated' || claim.status === 'rejected') {
                    playErrorBuzz();
                    showToast(
                      claim.reason ||
                        (claim.status === 'eliminated'
                          ? 'Báo KINH chưa chính xác! Bạn bị loại khỏi ván này.'
                          : 'Chưa đủ 5 số trên cùng một hàng.'),
                      'error'
                    );
                    if (claim.status === 'eliminated') {
                      setDetail((prev) => {
                        if (!prev) return prev;
                        const eliminatedUserIds = prev.gameState.eliminatedUserIds.includes(userId)
                          ? prev.gameState.eliminatedUserIds
                          : [...prev.gameState.eliminatedUserIds, userId];
                        return {
                          ...prev,
                          players: prev.players.map((p) =>
                            p.userId === userId ? { ...p, isEliminated: true } : p
                          ),
                          gameState: { ...prev.gameState, eliminatedUserIds },
                        };
                      });
                    }
                  }
                },
              }
            );
          }
        } else if (res.summary) {
          markRoundEndedLocally(
            current.room.code,
            current.gameState.matchId,
            res.summary
          );
          showToast(res.reason || 'Ván đấu đã kết thúc.', 'info');
        } else {
          playErrorBuzz();
          showToast(
            res.eliminated
              ? 'Báo KINH chưa chính xác! Bạn bị loại khỏi ván này.'
              : res.reason || 'Chưa đủ 5 số trên cùng một hàng.',
            'error'
          );
          if (res.eliminated) {
            setDetail((prev) => {
              if (!prev) return prev;
              const eliminatedUserIds = prev.gameState.eliminatedUserIds.includes(userId)
                ? prev.gameState.eliminatedUserIds
                : [...prev.gameState.eliminatedUserIds, userId];
              return {
                ...prev,
                players: prev.players.map((p) =>
                  p.userId === userId ? { ...p, isEliminated: true } : p
                ),
                gameState: { ...prev.gameState, eliminatedUserIds },
              };
            });
          }
        }
      } catch (err) {
        if (err instanceof ServiceError && err.code === 'INVALID_STATE') {
          stopAutoRandom();
          showToast('Ván đấu đã kết thúc.', 'info');
        } else {
          showToast(err instanceof Error ? err.message : 'Lỗi báo KINH.', 'error');
        }
      } finally {
        claimingKinhRef.current = false;
        setClaimingKinh(false);
      }
    },
    [markRoundEndedLocally, playErrorBuzz, playVictoryFanfare, refreshUser, showToast, stopAutoRandom, userId]
  );

  // Tự động báo KINH ngay khi tờ Lô Tô của người chơi đủ 5 số trên cùng một hàng ngang
  useEffect(() => {
    if (!detail || !userId || detail.room.status !== 'playing') return;
    const meNow = detail.players.find((p) => p.userId === userId);
    if (!meNow || meNow.isHost) return;
    const isEliminatedNow =
      detail.gameState.eliminatedUserIds.includes(userId) || Boolean(meNow.isEliminated);
    if (isEliminatedNow) return;

    const currentTicketNow = detail.gameState.myTickets[0] ?? restoredTicket;
    if (!currentTicketNow || detail.gameState.calledNumbers.length < 5) return;

    const summary = detail.gameState.roundSummary;
    const summaryMatches =
      summary &&
      (!detail.gameState.matchId ||
        !summary.matchId ||
        summary.matchId === detail.gameState.matchId);
    const alreadyWonNow = Boolean(
      summaryMatches && summary.winners.some((w) => w.userId === userId)
    );
    if (alreadyWonNow) return;

    const winCheck = checkRowWin(currentTicketNow, detail.gameState.calledNumbers);
    if (!winCheck.hasWin) return;

    const claimKey = `${detail.room.code}_${detail.gameState.matchId ?? 'round'}_${currentTicketNow.id}`;
    if (autoClaimedKeyRef.current === claimKey || claimingKinhRef.current) return;
    autoClaimedKeyRef.current = claimKey;

    void executeClaimKinh(currentTicketNow.id);
  }, [detail, userId, restoredTicket, executeClaimKinh]);

  const refreshPlayers = useCallback(
    async (options?: { silent?: boolean; forceRefresh?: boolean }) => {
      const current = detailRef.current;
      if (!current || refreshingPlayersRef.current) return;
      refreshingPlayersRef.current = true;
      setRefreshingPlayers(true);
      try {
        const isRemoteRoster =
          isFirebaseConfigured &&
          !current.room.hostId.startsWith('bot_') &&
          current.room.status !== 'waiting' &&
          Boolean(current.gameState.matchId);
        const players = isRemoteRoster
          ? (await getRoomRosterFirestore(current.room.code, current.gameState.matchId, {
              forceRefresh: options?.forceRefresh,
            })) ?? []
          : await roomService.listRoomPlayers(current.room.code);
        if (players.length === 0) return;
        setDetail((prev) => {
          if (!prev || prev.room.code !== current.room.code) return prev;
          const eliminatedSet = new Set(prev.gameState.eliminatedUserIds);
          const syncedPlayers = players.map((p) => ({
            ...p,
            isEliminated: p.isHost ? false : p.isEliminated || eliminatedSet.has(p.userId),
          }));
          return {
            ...prev,
            players: syncedPlayers,
          };
        });
      } catch (err) {
        if (!options?.silent) {
          showToast(
            err instanceof Error ? err.message : 'Không làm mới được danh sách người chơi.',
            'error'
          );
        }
      } finally {
        refreshingPlayersRef.current = false;
        setRefreshingPlayers(false);
      }
    },
    [showToast]
  );

  // Đọc duy nhất 1 document roster/current (cache trong localStorage theo matchId) khi vào ván đấu
  const syncedRoomCode = detail?.room.code ?? null;
  const syncedRoomStatus = detail?.room.status ?? null;
  const syncedMatchId = detail?.gameState.matchId ?? null;
  const syncedHostId = detail?.room.hostId ?? null;
  const isRemoteActiveRoom = Boolean(
    syncedRoomCode &&
      syncedHostId &&
      isFirebaseConfigured &&
      !syncedHostId.startsWith('bot_') &&
      syncedRoomStatus !== 'waiting'
  );

  useEffect(() => {
    if (!isRemoteActiveRoom || !syncedRoomCode || !syncedMatchId || !userId) return;
    const key = `${syncedRoomCode}_${syncedMatchId}`;
    if (loadedRosterKeyRef.current === key) return;
    loadedRosterKeyRef.current = key;
    void refreshPlayers({ silent: true, forceRefresh: false });
  }, [isRemoteActiveRoom, syncedRoomCode, syncedMatchId, userId, refreshPlayers]);

  // Chủ phòng lắng nghe các báo KINH trong claims/{uid} và xác thực tập trung
  const isRemoteHostPlaying = Boolean(
    isRemoteActiveRoom &&
      syncedRoomStatus === 'playing' &&
      userId &&
      syncedHostId === userId
  );

  useEffect(() => {
    if (!isRemoteHostPlaying || !syncedRoomCode) return;
    const unsubscribe = subscribeRoomClaimsHostFirestore(syncedRoomCode, {
      onPendingClaims: (claims) => {
        for (const claim of claims) {
          const claimKey = `${claim.matchId}_${claim.userId}_${claim.ticketId}`;
          if (processingClaimIdsRef.current.has(claimKey)) continue;
          processingClaimIdsRef.current.add(claimKey);
          void processKinhClaimAsHostFirestore(syncedRoomCode, claim)
            .then((result) => {
              if (result === 'eliminated' || result === 'rejected') {
                showToast(
                  result === 'eliminated'
                    ? `${claim.displayName} báo KINH sai và đã bị loại.`
                    : `${claim.displayName} báo KINH chưa hợp lệ.`,
                  'warning'
                );
              }
            })
            .catch(() => {
              processingClaimIdsRef.current.delete(claimKey);
            });
        }
      },
    });
    return () => {
      unsubscribe();
    };
  }, [isRemoteHostPlaying, syncedRoomCode, showToast]);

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
  const totalPlayerCount = detail.room.playerCount || detail.players.length;
  const activeRoundSummary =
    detail.gameState.roundSummary &&
    (detail.room.status === 'finished' ||
      !detail.gameState.matchId ||
      !detail.gameState.roundSummary.matchId ||
      detail.gameState.roundSummary.matchId === detail.gameState.matchId)
      ? detail.gameState.roundSummary
      : null;
  const roundWinners = activeRoundSummary?.winners ?? [];
  const winnerUserIds = roundWinners.map((w) => w.userId);
  const hasMyWon = !isHost && winnerUserIds.includes(user.id);
  const maxWinnersLimit = detail.room.maxWinners ?? 200;
  const maxWinnersLabel = maxWinnersLimit < 200 ? `/${maxWinnersLimit}` : '';

  const activeWinCheck =
    !isHost &&
    !isEliminated &&
    !hasMyWon &&
    detail.room.status === 'playing' &&
    currentTicket &&
    calledNumbers.length >= 5
      ? checkRowWin(currentTicket, calledNumbers)
      : { hasWin: false, winningRows: [] as number[] };
  const hasWinningRow = activeWinCheck.hasWin;
  const activeWinningRows = activeWinCheck.winningRows;
  const canClickKinh = hasMyWon || (hasWinningRow && !claimingKinh);
  const ballEmptyMessage = isHost
    ? autoRandomRunning
      ? `Đang chọn số ngẫu nhiên theo tốc độ ${getSpeedLabel(detail.room.callSpeed)}...`
      : detail.room.callMode === 'manual'
      ? 'Chủ phòng nhấp chọn số trên bảng 1–90 hoặc bấm Chọn ngẫu nhiên.'
      : 'Bấm Chọn ngẫu nhiên để tự quay số hoặc nhấp chọn số trực tiếp.'
    : 'Đang chờ chủ phòng chọn số...';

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

  const handleKinhClick = () => {
    if (hasMyWon) {
      setVictoryModalOpen(true);
      return;
    }
    if (!currentTicket || !canClickKinh) return;
    void executeClaimKinh(currentTicket.id);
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
      const isFinished = detailRef.current?.room.status === 'finished';
      setDetail((prev) => {
        if (!prev) return prev;
        const alreadyHas = prev.gameState.calledNumbers.includes(calledNum);
        const nextCalled = alreadyHas
          ? prev.gameState.calledNumbers
          : [...prev.gameState.calledNumbers, calledNum];
        return {
          ...prev,
          gameState: {
            ...prev.gameState,
            calledNumbers: nextCalled,
            lastCalledNumber: calledNum,
          },
        };
      });
      if (
        !isFinished &&
        botMode &&
        (!isFirebaseConfigured || detail.room.hostId.startsWith('bot_'))
      ) {
        const refreshed = await roomService.getRoom(detail.room.code);
        if (refreshed.room.status === 'finished' && refreshed.gameState.roundSummary) {
          markRoundEndedLocally(
            detail.room.code,
            refreshed.gameState.matchId,
            refreshed.gameState.roundSummary
          );
          return;
        }
      }
      if (!isFinished) {
        announceNumber(calledNum);
      }
    } catch (err) {
      if (err instanceof ServiceError && err.code === 'INVALID_STATE') {
        stopAutoRandom();
        showToast('Ván đấu đã kết thúc.', 'info');
      } else {
        showToast(err instanceof Error ? err.message : 'Không thể chọn số này.', 'error');
      }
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

      <div className="w-full max-w-[1320px] mx-auto px-2.5 sm:px-5 py-1.5 sm:py-2 flex-1 min-h-0 flex flex-col gap-1.5 sm:gap-2 overflow-hidden">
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
                onClick={() => {
                  setMobilePanel('players');
                  if (detail.players.length !== detail.room.playerCount) {
                    void refreshPlayers({ silent: true });
                  }
                }}
                className={cn(
                  'min-h-[30px] px-2 rounded-lg text-[11px] font-semibold truncate',
                  mobilePanel === 'players'
                    ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
                    : 'text-stone-600 dark:text-stone-300'
                )}
              >
                Phòng ({totalPlayerCount})
              </button>
            </div>

            {/* Giao diện Chủ phòng điều phối & chọn số (vừa gọn 1 màn hình, không cuộn) */}
            <div className="flex-1 min-h-0 h-full grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_260px] lg:grid-cols-[minmax(0,1fr)_290px] grid-rows-[auto_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)] gap-1.5 sm:gap-2.5 lg:gap-3 items-stretch">
              {/* Cột trái (md+): Bóng số + Bảng chọn số 1-90 tự co giãn vừa màn hình */}
              <div
                className={cn(
                  'min-w-0 min-h-0 h-full flex flex-col gap-1.5 sm:gap-2 order-2 md:order-none md:col-start-1 md:row-start-1 md:row-span-2',
                  mobilePanel === 'players' && 'hidden md:flex'
                )}
              >
                <div className="shrink-0">
                  <LotoBall
                    lastNumber={lastNumber}
                    calledCount={calledNumbers.length}
                    emptyMessage={ballEmptyMessage}
                    compact
                  />
                </div>

                <div className="flex-1 min-h-0">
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
                    fillHeight
                    onPickNumber={(num) => void handlePickNumber(num)}
                  />
                </div>
              </div>

              {/* Phía trên cột phải (md+): Điều khiển chọn ngẫu nhiên / tạm dừng & âm thanh */}
              <div
                className={cn(
                  'min-w-0 shrink-0 flex flex-col gap-2 order-1 md:order-none md:col-start-2 md:row-start-1',
                  mobilePanel === 'players' && 'hidden md:flex'
                )}
              >
                <div className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2 sm:p-2.5 shadow-sm flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setVoiceEnabled(!voiceEnabled)}
                        className={cn(
                          'w-8 h-8 rounded-lg border flex items-center justify-center transition-colors shrink-0',
                          voiceEnabled
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                            : 'border-stone-300 dark:border-stone-700 text-stone-500'
                        )}
                        aria-label={voiceEnabled ? t.play.voiceOn : t.play.voiceOff}
                      >
                        {voiceEnabled ? (
                          <Volume2 className="w-3.5 h-3.5" />
                        ) : (
                          <VolumeX className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowSettings((v) => !v)}
                        className="w-8 h-8 rounded-lg border border-stone-300 dark:border-stone-700 flex items-center justify-center hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0"
                        aria-label="Cài đặt âm thanh"
                      >
                        <Settings className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 truncate text-right">
                      {autoRandomRunning
                        ? `Tốc độ: ${getSpeedLabel(detail.room.callSpeed)}`
                        : 'Chọn & hô số'}
                    </span>
                  </div>

                  {detail.room.status === 'playing' && !botMode ? (
                    <button
                      type="button"
                      onClick={handleToggleAutoRandom}
                      disabled={calledNumbers.length >= 90 && !autoRandomRunning}
                      className={cn(
                        'w-full min-h-[36px] sm:min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-45',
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
                  ) : (
                    detail.room.callMode === 'manual' &&
                    detail.room.status === 'playing' && (
                      <button
                        type="button"
                        onClick={() => void handleManualCallNext()}
                        disabled={callingManual}
                        className="w-full min-h-[36px] sm:min-h-[40px] px-3 rounded-xl bg-stone-900 dark:bg-stone-100 dark:text-stone-900 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-45"
                      >
                        <Megaphone className="w-3.5 h-3.5" />
                        <span>Ngẫu nhiên</span>
                      </button>
                    )
                  )}

                  {roundWinners.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setVictoryModalOpen(true)}
                      className="w-full min-h-[34px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors shadow-xs"
                    >
                      <Award className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Xem kết quả KINH ({roundWinners.length}
                        {maxWinnersLabel})
                      </span>
                    </button>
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

                      <div className="flex items-center gap-2">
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
                          className="flex-1 min-w-0 accent-red-700"
                        />
                        {USE_MOCK && gameHub.simulateReconnect && (
                          <button
                            type="button"
                            onClick={() => gameHub.simulateReconnect?.()}
                            className="px-2 py-1 rounded-lg border border-stone-300 dark:border-stone-700 font-medium inline-flex items-center gap-1 shrink-0"
                          >
                            <Wifi className="w-3 h-3" />
                            <span>Test</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Phía dưới cột phải (md+): Thông tin phòng & danh sách người chơi */}
              <div
                className={cn(
                  'min-w-0 min-h-0 h-full flex flex-col order-3 md:order-none md:col-start-2 md:row-start-2 row-span-2 md:row-span-1',
                  mobilePanel !== 'players' && 'hidden md:flex'
                )}
              >
                <RoomPlayersPanel
                  room={detail.room}
                  players={detail.players}
                  currentUserId={user.id}
                  isCurrentUserHost
                  onReportPlayer={(id, name) => setReportTarget({ id, name })}
                  onCloseRoom={() => setCloseConfirmOpen(true)}
                  onRefreshPlayers={() => void refreshPlayers({ forceRefresh: true })}
                  refreshingPlayers={refreshingPlayers}
                  winnerUserIds={winnerUserIds}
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
                onClick={() => {
                  setMobilePanel('players');
                  if (detail.players.length !== detail.room.playerCount) {
                    void refreshPlayers({ silent: true });
                  }
                }}
                className={cn(
                  'min-h-[30px] px-1 rounded-lg text-[11px] font-semibold truncate',
                  mobilePanel === 'players'
                    ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
                    : 'text-stone-600 dark:text-stone-300'
                )}
              >
                Phòng ({totalPlayerCount})
              </button>
            </div>

            {/* Bố cục 3 cột gọn cho người chơi: Trái (Số vừa gọi + Bảng số 1-90) | Giữa (Tờ Lô Tô) | Phải (Phòng & Người chơi) */}
            <div className="flex-1 min-h-0 h-full grid grid-cols-1 md:grid-cols-[235px_minmax(0,1fr)_225px] lg:grid-cols-[275px_minmax(0,1fr)_270px] gap-2 sm:gap-3 lg:gap-4 items-stretch">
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
                  {hasMyWon ? (
                    <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 px-3 py-2 flex items-center justify-between gap-2 text-xs sm:text-sm">
                      <span className="font-bold text-emerald-900 dark:text-emerald-200 inline-flex items-center gap-1.5 min-w-0 truncate">
                        <Award className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span className="truncate">Bạn đã KINH!</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setVictoryModalOpen(true)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] sm:text-xs font-semibold shrink-0 whitespace-nowrap"
                      >
                        Mở lại kết quả
                      </button>
                    </div>
                  ) : roundWinners.length > 0 ? (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-amber-900 dark:text-amber-200 truncate">
                        Đã có {roundWinners.length}
                        {maxWinnersLabel} người KINH · Ván vẫn tiếp tục
                      </span>
                      <button
                        type="button"
                        onClick={() => setVictoryModalOpen(true)}
                        className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-stone-950 text-[11px] font-bold shrink-0 whitespace-nowrap"
                      >
                        Xem
                      </button>
                    </div>
                  ) : null}

                  {currentTicket && (
                    <LotoTicket
                      ticket={currentTicket}
                      index={0}
                      calledNumbers={calledNumbers}
                      markedNumbers={manualMarked}
                      markMode="auto"
                      winningRows={activeWinningRows}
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

                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        Tự động dò số &amp; KINH
                      </span>
                    </div>

                    <div className="hidden md:flex items-center gap-1.5 sm:gap-2 ml-auto">
                      <button
                        type="button"
                        disabled={!canClickKinh}
                        onClick={handleKinhClick}
                        title={
                          hasMyWon
                            ? 'Bấm để mở lại bảng kết quả KINH của bạn'
                            : hasWinningRow
                            ? 'Bấm để báo KINH ngay!'
                            : 'Cần đủ 5 số trên cùng một hàng để báo KINH'
                        }
                        className={cn(
                          'inline-flex min-h-[40px] px-5 rounded-xl font-extrabold text-sm tracking-wide items-center gap-1.5 shadow-sm transition-all whitespace-nowrap',
                          hasMyWon
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : hasWinningRow
                            ? 'bg-gradient-to-r from-amber-400 via-yellow-400 to-orange-400 hover:from-amber-500 hover:to-orange-500 text-red-950 ring-2 ring-amber-200 dark:ring-amber-300 animate-kinh-ready cursor-pointer'
                            : 'bg-amber-500 hover:bg-amber-600 disabled:bg-stone-300 dark:disabled:bg-stone-800 disabled:text-stone-500 dark:disabled:text-stone-400 disabled:cursor-not-allowed text-stone-950'
                        )}
                      >
                        {hasMyWon ? (
                          <Award className="w-4 h-4 relative z-10" />
                        ) : (
                          <Bell
                            className={cn(
                              'w-4 h-4 relative z-10',
                              hasWinningRow && 'animate-bell-ring'
                            )}
                          />
                        )}
                        <span className="relative z-10">
                          {hasMyWon
                            ? 'Xem kết quả KINH'
                            : claimingKinh
                            ? 'Đang kiểm tra...'
                            : t.play.kinhButton}
                        </span>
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
                  'min-w-0 min-h-0 h-full flex flex-col',
                  mobilePanel !== 'players' && 'hidden md:flex'
                )}
              >
                <RoomPlayersPanel
                  room={detail.room}
                  players={detail.players}
                  currentUserId={user.id}
                  isCurrentUserHost={false}
                  onReportPlayer={(id, name) => setReportTarget({ id, name })}
                  onCloseRoom={() => setCloseConfirmOpen(true)}
                  onRefreshPlayers={() => void refreshPlayers({ forceRefresh: true })}
                  refreshingPlayers={refreshingPlayers}
                  winnerUserIds={winnerUserIds}
                />
              </div>
            </div>

            {/* Nút KINH cố định dưới đáy cột flex trên mobile (< 768px) — không che nội dung */}
            <div className="md:hidden shrink-0 pt-0.5">
              <button
                type="button"
                disabled={!canClickKinh}
                onClick={handleKinhClick}
                title={
                  hasMyWon
                    ? 'Bấm để mở lại bảng kết quả KINH của bạn'
                    : hasWinningRow
                    ? 'Bấm để báo KINH ngay!'
                    : 'Cần đủ 5 số trên cùng một hàng để báo KINH'
                }
                className={cn(
                  'w-full h-10 rounded-xl font-extrabold text-sm tracking-wide inline-flex items-center justify-center gap-1.5 shadow-sm transition-all',
                  hasMyWon
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : hasWinningRow
                    ? 'bg-gradient-to-r from-amber-400 via-yellow-400 to-orange-400 hover:from-amber-500 hover:to-orange-500 text-red-950 ring-2 ring-amber-200 dark:ring-amber-300 animate-kinh-ready cursor-pointer'
                    : 'bg-amber-500 hover:bg-amber-600 disabled:bg-stone-300 dark:disabled:bg-stone-800 disabled:text-stone-500 dark:disabled:text-stone-400 disabled:cursor-not-allowed text-stone-950'
                )}
              >
                {hasMyWon ? (
                  <Award className="w-4 h-4 relative z-10" />
                ) : (
                  <Bell
                    className={cn(
                      'w-4 h-4 relative z-10',
                      hasWinningRow && 'animate-bell-ring'
                    )}
                  />
                )}
                <span className="relative z-10">
                  {hasMyWon
                    ? 'Xem kết quả KINH'
                    : claimingKinh
                    ? 'Đang kiểm tra...'
                    : t.play.kinhButton}
                </span>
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
        open={victoryModalOpen && Boolean(activeRoundSummary)}
        summary={activeRoundSummary}
        roomStatus={detail.room.status}
        maxWinners={detail.room.maxWinners}
        isHost={isHost}
        isBotHost={detail.room.hostId.startsWith('bot_')}
        preferredWinnerUserId={user.id}
        onClose={() => setVictoryModalOpen(false)}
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
