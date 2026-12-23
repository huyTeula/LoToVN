import { useState } from 'react';
import { Check, Copy, Crown, Flag, Power, QrCode, RefreshCw, UserX } from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { RoomPlayer, RoomSummary } from '../types';
import { cn } from '../utils/cn';
import { getCallModeLabel, getSpeedLabel } from '../utils/format';
import { buildRoomJoinUrl } from '../utils/roomUrl';
import { Avatar } from './Avatar';
import { RoomQrOverlay } from './RoomQrView';

interface RoomPlayersPanelProps {
  room: RoomSummary;
  players: RoomPlayer[];
  currentUserId: string;
  isCurrentUserHost: boolean;
  onKickPlayer?: (userId: string) => void;
  onReportPlayer?: (userId: string, displayName: string) => void;
  onCloseRoom?: () => void;
  onRefreshPlayers?: () => void;
  refreshingPlayers?: boolean;
  winnerUserIds?: string[];
}

export function RoomPlayersPanel({
  room,
  players,
  currentUserId,
  isCurrentUserHost,
  onKickPlayer,
  onReportPlayer,
  onCloseRoom,
  onRefreshPlayers,
  refreshingPlayers = false,
  winnerUserIds = [],
}: RoomPlayersPanelProps) {
  const { showToast } = useApp();
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const winnerSet = new Set(winnerUserIds);

  // Luôn đảm bảo Host đứng ở vị trí số 1
  const orderedPlayers = [...players].sort((a, b) => {
    if (a.isHost && !b.isHost) return -1;
    if (!a.isHost && b.isHost) return 1;
    return 0;
  });

  const handleCopy = async () => {
    const joinUrl = buildRoomJoinUrl(room.code);
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      showToast('Đã sao chép link mời bạn bè!', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast(`Mã phòng: ${room.code}`, 'info');
    }
  };

  return (
    <div className="rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2.5 sm:p-3.5 shadow-sm flex flex-col h-full max-h-full min-h-0 space-y-2 sm:space-y-3">
      {/* Thông tin phòng: Tên phòng & Mã phòng */}
      <div className="shrink-0 space-y-1.5 sm:space-y-2 pb-2 sm:pb-3 border-b border-stone-200 dark:border-stone-800">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display font-bold text-sm sm:text-base text-stone-900 dark:text-stone-100 leading-snug break-words">
              {room.name}
            </h2>
            <p className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              {getSpeedLabel(room.callSpeed)} · {getCallModeLabel(room.callMode)} ·{' '}
              {winnerUserIds.length > 0
                ? `KINH ${winnerUserIds.length}/${room.maxWinners ?? 200}`
                : `Tối đa ${room.maxWinners ?? 200} KINH`}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-stone-100 dark:bg-stone-900">
          <div className="text-[11px] sm:text-xs min-w-0 truncate">
            <span className="text-stone-500 dark:text-stone-400">Mã phòng: </span>
            <span className="font-mono font-extrabold text-red-700 dark:text-amber-400 tracking-wider">
              {room.code}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-stone-700 dark:text-stone-300 hover:text-red-700 dark:hover:text-amber-300 whitespace-nowrap"
              aria-label="Hiện mã QR tham gia phòng"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>QR</span>
            </button>
            <span className="w-px h-3.5 bg-stone-300 dark:bg-stone-700" aria-hidden="true" />
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-stone-700 dark:text-stone-300 hover:text-red-700 dark:hover:text-amber-300 whitespace-nowrap"
              aria-label="Sao chép link mời phòng"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Đã chép</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Mời</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Danh sách người chơi trong phòng - Host ở vị trí #1 */}
      <div className="flex-1 min-h-0 flex flex-col space-y-1.5 sm:space-y-2">
        <div className="shrink-0 flex items-center justify-between text-[11px] sm:text-xs font-bold text-stone-700 dark:text-stone-300">
          <div className="flex items-center gap-1.5">
            <span>Người chơi</span>
            {onRefreshPlayers && (isCurrentUserHost || room.status !== 'waiting') && (
              <button
                type="button"
                onClick={onRefreshPlayers}
                disabled={refreshingPlayers}
                aria-label="Làm mới danh sách người chơi"
                title="Làm mới danh sách người chơi"
                className="p-0.5 rounded text-stone-400 hover:text-red-700 dark:hover:text-amber-300 disabled:opacity-40"
              >
                <RefreshCw
                  className={cn('w-3 h-3', refreshingPlayers && 'animate-spin')}
                />
              </button>
            )}
          </div>
          <span className="tabular-nums text-stone-500 dark:text-stone-400">
            {isCurrentUserHost && room.status === 'waiting'
              ? orderedPlayers.length || room.playerCount
              : room.playerCount || orderedPlayers.length}
            /{room.maxPlayers}
          </span>
        </div>

        {!isCurrentUserHost && room.status === 'waiting' ? (
          <div className="rounded-xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 p-3 space-y-1.5 text-[11px] sm:text-xs text-stone-600 dark:text-stone-300">
            <div className="font-semibold text-stone-900 dark:text-stone-100 tabular-nums">
              Hiện có {room.playerCount || orderedPlayers.length}/{room.maxPlayers} người trong phòng chờ
            </div>
            <p className="leading-relaxed text-stone-500 dark:text-stone-400">
              Chỉ chủ phòng theo dõi danh sách trong lúc chờ. Danh sách đầy đủ sẽ hiển thị cho mọi người ngay khi ván đấu bắt đầu.
            </p>
          </div>
        ) : (
          <>
            {refreshingPlayers && orderedPlayers.length < room.playerCount && (
              <p className="text-[10px] sm:text-[11px] text-stone-400 dark:text-stone-500">
                Đang cập nhật danh sách người chơi...
              </p>
            )}

            <div className="flex-1 min-h-0 divide-y divide-stone-100 dark:divide-stone-800 overflow-y-auto thin-scrollbar">
          {orderedPlayers.map((p, index) => {
            const isMe = p.userId === currentUserId;
            const hasWon = winnerSet.has(p.userId);
            return (
              <div
                key={p.userId}
                className="py-1.5 sm:py-2 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-4 text-[11px] font-bold tabular-nums text-stone-400 shrink-0">
                    {index + 1}.
                  </span>
                  <Avatar avatarId={p.avatarId} name={p.displayName} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold truncate flex items-center gap-1">
                      <span className={cn(isMe && 'text-red-700 dark:text-amber-300')}>
                        {p.displayName}
                      </span>
                      {p.isHost && (
                        <Crown
                          className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-500 shrink-0"
                          aria-label="Chủ phòng"
                        />
                      )}
                      {hasWon && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 text-[9px] font-extrabold leading-none shrink-0">
                          KINH
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] sm:text-[11px] text-stone-500 dark:text-stone-400">
                      {p.isHost
                        ? p.isBot
                          ? 'Chủ phòng (Bot) · Điều phối'
                          : 'Chủ phòng · Điều phối'
                        : room.status === 'waiting'
                        ? p.ticketCount > 0
                          ? p.isBot
                            ? 'Bot · Đã nhận tờ · Sẵn sàng'
                            : 'Đã nhận tờ · Sẵn sàng'
                          : 'Đang cấp tờ...'
                        : hasWon
                        ? 'Đã KINH'
                        : p.isBot
                        ? 'Bot · Đang chơi'
                        : 'Đang chơi'}
                      {p.isEliminated ? ' · Đã loại' : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {!isMe && onReportPlayer && (
                    <button
                      type="button"
                      onClick={() => onReportPlayer(p.userId, p.displayName)}
                      className="w-7 h-7 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center text-stone-400 hover:text-red-600"
                      aria-label={`Báo cáo ${p.displayName}`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {isCurrentUserHost && !isMe && onKickPlayer && (
                    <button
                      type="button"
                      onClick={() => onKickPlayer(p.userId)}
                      className="w-7 h-7 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/50 flex items-center justify-center text-stone-400 hover:text-red-700"
                      aria-label={`Mời ${p.displayName} ra khỏi phòng`}
                    >
                      <UserX className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
            </div>
          </>
        )}
      </div>

      {isCurrentUserHost && onCloseRoom && (
        <div className="shrink-0 pt-2 border-t border-stone-200 dark:border-stone-800">
          <button
            type="button"
            onClick={onCloseRoom}
            className="w-full min-h-[34px] px-3 rounded-xl border border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Power className="w-3.5 h-3.5" />
            <span>Kết thúc phòng chơi</span>
          </button>
        </div>
      )}
      <RoomQrOverlay
        open={qrOpen}
        roomCode={room.code}
        roomName={room.name}
        hostName={room.hostName}
        onClose={() => setQrOpen(false)}
      />
    </div>
  );
}
