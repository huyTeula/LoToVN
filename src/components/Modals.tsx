import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Coins,
  Flag,
  LogOut,
  Pencil,
  Power,
  RotateCcw,
  Save,
  WifiOff,
  X,
} from 'lucide-react';
import { profileService } from '../services';
import { useApp } from '../store/AppContext';
import type { ReportReason, RoomStatus, RoundSummary } from '../types';
import { Avatar } from './Avatar';
import { LotoTicket } from './LotoTicket';

export function ConnectionBanner({
  visible,
  message,
}: {
  visible: boolean;
  message: string;
}) {
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="assertive"
      className="bg-amber-600 text-white px-4 py-2.5 text-sm font-medium flex items-center justify-center gap-2"
    >
      <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-4 sm:p-6 shadow-xl space-y-3 sm:space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h3
              id="confirm-modal-title"
              className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100"
            >
              {title}
            </h3>
            <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              {description}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 sm:gap-3 pt-1 sm:pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[38px] sm:min-h-[44px] px-3.5 sm:px-4 py-1.5 rounded-xl border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-medium hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={
              danger
                ? 'min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 py-1.5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold'
                : 'min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold'
            }
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ReportModalProps {
  open: boolean;
  targetUserId: string | null;
  targetName: string;
  roomCode?: string;
  onClose: () => void;
}

const REPORT_REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: 'offensive_chat', label: 'Ngôn từ thiếu văn minh / xúc phạm' },
  { value: 'spam', label: 'Spam tin nhắn hoặc quảng cáo' },
  { value: 'harassment', label: 'Quấy rối người chơi khác' },
  { value: 'cheating', label: 'Nghi ngờ gian lận' },
  { value: 'other', label: 'Lý do khác' },
];

export function ReportModal({
  open,
  targetUserId,
  targetName,
  roomCode,
  onClose,
}: ReportModalProps) {
  const { showToast } = useApp();
  const [reason, setReason] = useState<ReportReason>('offensive_chat');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open || !targetUserId) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await profileService.submitReport({
        targetUserId,
        roomCode,
        reason,
        note: note.trim() || 'Báo cáo từ phòng chơi.',
      });
      showToast('Đã gửi báo cáo đến quản trị viên. Cảm ơn bạn!', 'success');
      setNote('');
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể gửi báo cáo.',
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-4 sm:p-6 shadow-xl space-y-3 sm:space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 sm:w-5 sm:h-5 text-red-700" aria-hidden="true" />
            <h3 id="report-modal-title" className="text-base sm:text-lg font-bold">
              Báo cáo người chơi
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center"
            aria-label="Đóng hộp thoại báo cáo"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400">
          Người bị báo cáo: <strong className="text-stone-900 dark:text-stone-100">{targetName}</strong>
        </p>

        <div className="space-y-1">
          <label className="block text-xs sm:text-sm font-medium">Lý do</label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value as ReportReason)}
            className="w-full h-10 sm:h-11 px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
          >
            {REPORT_REASONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-xs sm:text-sm font-medium">Ghi chú thêm</label>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Mô tả ngắn hành vi vi phạm..."
            className="w-full p-2.5 sm:p-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 sm:gap-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] sm:min-h-[44px] px-3.5 sm:px-4 rounded-xl border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-medium"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold disabled:opacity-50"
          >
            {submitting ? 'Đang gửi...' : 'Gửi báo cáo'}
          </button>
        </div>
      </form>
    </div>
  );
}

interface VictoryModalProps {
  open: boolean;
  summary: RoundSummary | null;
  roomStatus?: RoomStatus;
  maxWinners?: number;
  isHost: boolean;
  isBotHost?: boolean;
  preferredWinnerUserId?: string | null;
  onClose: () => void;
  onNewRound: () => void;
  onCloseRoom: () => void;
  onLeaveRoom: () => void;
}

export function VictoryModal({
  open,
  summary,
  roomStatus = 'finished',
  maxWinners,
  isHost,
  isBotHost = false,
  preferredWinnerUserId = null,
  onClose,
  onNewRound,
  onCloseRoom,
  onLeaveRoom,
}: VictoryModalProps) {
  const [selection, setSelection] = useState<{ key: string; index: number }>({
    key: '',
    index: 0,
  });

  if (!open || !summary) return null;

  const isStillPlaying = roomStatus === 'playing';
  const roundKey = `${summary.matchId}-${summary.winners.length}`;
  const preferredIdx = preferredWinnerUserId
    ? summary.winners.findIndex((w) => w.userId === preferredWinnerUserId)
    : -1;
  const defaultIdx = preferredIdx >= 0 ? preferredIdx : 0;
  const rawIdx = selection.key === roundKey ? selection.index : defaultIdx;
  const activeIdx =
    summary.winners.length > 0
      ? Math.min(Math.max(0, rawIdx), summary.winners.length - 1)
      : 0;
  const activeWinner = summary.winners[activeIdx] ?? null;
  const isViewerWinner = Boolean(
    preferredWinnerUserId &&
      summary.winners.some((w) => w.userId === preferredWinnerUserId)
  );

  const userTickets = activeWinner
    ? (summary.winningTicketsByUser[activeWinner.userId] ?? [])
    : [];
  const winningTicket = activeWinner
    ? userTickets.find((t) => t.id === activeWinner.ticketId) ?? userTickets[0]
    : undefined;
  const firstRowIdx = activeWinner?.winningRows[0] ?? 0;
  const derivedNumbers = activeWinner
    ? activeWinner.winningNumbers && activeWinner.winningNumbers.length > 0
      ? activeWinner.winningNumbers
      : (winningTicket?.grid[firstRowIdx] ?? [])
          .filter((n): n is number => n !== null)
          .sort((a, b) => a - b)
    : [];

  const lastCalled = summary.calledNumbers[summary.calledNumbers.length - 1] ?? '--';

  const statsBlock = (
    <div className="grid grid-cols-3 gap-1.5 sm:gap-2 text-center">
      <div className="px-1.5 py-1 sm:py-2 rounded-lg bg-stone-100 dark:bg-stone-800/80">
        <div className="text-[10px] sm:text-[11px] text-stone-500 dark:text-stone-400 leading-tight">
          Số đã hô
        </div>
        <div className="text-sm sm:text-base font-bold tabular-nums leading-tight mt-0.5">
          {summary.totalCalled}
        </div>
      </div>
      <div className="px-1.5 py-1 sm:py-2 rounded-lg bg-stone-100 dark:bg-stone-800/80">
        <div className="text-[10px] sm:text-[11px] text-stone-500 dark:text-stone-400 leading-tight">
          Người thắng
        </div>
        <div className="text-sm sm:text-base font-bold tabular-nums leading-tight mt-0.5">
          {typeof maxWinners === 'number' && maxWinners >= 1 && maxWinners < 200
            ? `${summary.winners.length}/${maxWinners}`
            : summary.winners.length}
        </div>
      </div>
      <div className="px-1.5 py-1 sm:py-2 rounded-lg bg-stone-100 dark:bg-stone-800/80">
        <div className="text-[10px] sm:text-[11px] text-stone-500 dark:text-stone-400 leading-tight">
          Số cuối
        </div>
        <div className="text-sm sm:text-base font-bold tabular-nums leading-tight mt-0.5">
          {lastCalled}
        </div>
      </div>
    </div>
  );

  const waitingNotice = !isHost && (
    <div className="rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-100/80 dark:bg-stone-900/70 px-2.5 py-1 sm:py-1.5 text-center text-[11px] sm:text-xs font-medium text-stone-700 dark:text-stone-300 leading-snug">
      {isStillPlaying
        ? isViewerWinner
          ? 'Bạn vẫn ở trong phòng. Có thể đóng để xem bàn chơi hoặc mở lại trình chủ phòng.'
          : 'Phòng chơi vẫn đang tiếp tục! Đóng bảng này để tiếp tục dò số.'
        : isBotHost
        ? 'Chủ phòng Bot đã tạm dừng. Bạn có thể bắt đầu ván mới hoặc rời phòng.'
        : 'Đang đợi chủ phòng bắt đầu ván mới hoặc kết thúc phòng...'}
    </div>
  );

  const actionButtons = (
    <div className="grid grid-cols-2 sm:flex sm:flex-col gap-1.5 sm:gap-2">
      {isHost ? (
        <>
          {isStillPlaying ? (
            <button
              type="button"
              onClick={onClose}
              className="col-span-2 w-full min-h-[36px] sm:min-h-[42px] px-3 sm:px-4 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <span>Đóng &amp; tiếp tục hô số</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onNewRound}
            className="order-2 sm:order-1 w-full min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-4 py-1.5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-[11px] sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>Bắt đầu lại</span>
          </button>

          <button
            type="button"
            onClick={onCloseRoom}
            className="order-1 sm:order-2 w-full min-h-[36px] sm:min-h-[40px] px-2 sm:px-4 py-1.5 rounded-xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 text-[11px] sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
          >
            <Power className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>Kết thúc phòng chơi</span>
          </button>
        </>
      ) : isStillPlaying ? (
        <>
          <button
            type="button"
            onClick={onClose}
            className="col-span-2 w-full min-h-[36px] sm:min-h-[42px] px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white dark:text-stone-900 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <span>{isViewerWinner ? 'Thu gọn (có thể mở lại)' : 'Đóng & chơi tiếp'}</span>
          </button>
          <button
            type="button"
            onClick={onLeaveRoom}
            className="col-span-2 w-full min-h-[34px] sm:min-h-[38px] px-3 py-1 rounded-xl border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Rời phòng</span>
          </button>
        </>
      ) : isBotHost ? (
        <>
          <button
            type="button"
            onClick={onNewRound}
            className="order-2 sm:order-1 w-full min-h-[36px] sm:min-h-[42px] px-2.5 sm:px-4 py-1.5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-[11px] sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>Ván mới (Bot)</span>
          </button>

          <button
            type="button"
            onClick={onLeaveRoom}
            className="order-1 sm:order-2 w-full min-h-[36px] sm:min-h-[42px] px-2.5 sm:px-4 py-1.5 rounded-xl border border-stone-300 dark:border-stone-700 text-[11px] sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>Rời phòng</span>
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={onLeaveRoom}
          className="col-span-2 w-full min-h-[36px] sm:min-h-[42px] px-3 py-1.5 rounded-xl border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          <span>Rời phòng</span>
        </button>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center px-2 py-1 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="victory-title"
    >
      <div
        className={
          activeWinner
            ? 'relative w-full max-w-4xl max-h-[98dvh] flex flex-col rounded-2xl bg-[#FFFDF7] dark:bg-[#1F1A18] border-2 border-amber-500 px-2.5 py-1.5 sm:p-4 shadow-xl gap-1.5 sm:gap-3'
            : 'relative w-full max-w-md max-h-[98dvh] flex flex-col rounded-2xl bg-[#FFFDF7] dark:bg-[#1F1A18] border-2 border-amber-500 px-3.5 py-3 sm:p-5 shadow-xl gap-2.5 sm:gap-3'
        }
      >
        {/* Nút đóng góc phải để người thắng thu gọn và mở lại khi cần */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng bảng kết quả"
          className="absolute top-1.5 right-1.5 sm:top-2.5 sm:right-2.5 w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-stone-200/70 dark:hover:bg-stone-800 flex items-center justify-center text-stone-600 dark:text-stone-300"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header gọn trên 1 hàng */}
        <div className="shrink-0 flex items-center justify-center gap-2 sm:gap-2.5 px-7">
          <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Award className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
          </div>
          <h2
            id="victory-title"
            className="font-display text-base sm:text-2xl font-bold text-red-800 dark:text-amber-300 leading-tight truncate"
          >
            {activeWinner
              ? isStillPlaying
                ? typeof maxWinners === 'number' && maxWinners >= 1 && maxWinners < 200
                  ? `Kết quả KINH (${summary.winners.length}/${maxWinners} người)`
                  : `Kết quả KINH (${summary.winners.length} người)`
                : typeof maxWinners === 'number' && maxWinners >= 1 && maxWinners < 200 && summary.winners.length >= maxWinners
                ? `Đã đủ ${summary.winners.length}/${maxWinners} người KINH!`
                : 'Đã có người chơi KINH!'
              : 'Ván đấu đã kết thúc'}
          </h2>
        </div>

        {/* Bộ chọn người thắng nếu có nhiều người cùng KINH */}
        {summary.winners.length > 1 && (
          <div
            className="shrink-0 flex items-center justify-start sm:justify-center gap-1 overflow-x-auto pb-0.5 thin-scrollbar"
            role="tablist"
            aria-label="Chọn người thắng"
          >
            {summary.winners.map((winner, idx) => {
              const isSelected = idx === activeIdx;
              const isMe = winner.userId === preferredWinnerUserId;
              return (
                <button
                  key={`${winner.userId}-${winner.ticketId}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelection({ key: roundKey, index: idx })}
                  className={
                    isSelected
                      ? 'px-2.5 py-0.5 sm:py-1 rounded-lg bg-red-700 text-white text-[11px] sm:text-xs font-semibold shadow-xs whitespace-nowrap shrink-0'
                      : 'px-2.5 py-0.5 sm:py-1 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 text-[11px] sm:text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap shrink-0'
                  }
                >
                  {winner.displayName}
                  {isMe ? ' (Bạn)' : ''}
                </button>
              );
            })}
          </div>
        )}

        {activeWinner ? (
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.4fr)_minmax(250px,1fr)] gap-1.5 sm:gap-4 items-center">
            {/* Cột trái trên sm+: toàn bộ tờ lô tô được KINH */}
            <div className="order-2 sm:order-1 min-w-0">
              {winningTicket && (
                <LotoTicket
                  ticket={winningTicket}
                  index={0}
                  calledNumbers={summary.calledNumbers}
                  markedNumbers={new Set(summary.calledNumbers)}
                  markMode="auto"
                  winningRows={activeWinner.winningRows}
                  interactive={false}
                  compact
                />
              )}
            </div>

            {/* Cột phải trên sm+: thông tin người thắng, 5 số KINH, thống kê & nút hành động */}
            <div className="order-1 sm:order-2 flex flex-col gap-1.5 sm:gap-3 min-w-0">
              <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900/70 p-1.5 sm:p-3 space-y-1 sm:space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar
                      avatarId={activeWinner.avatarId}
                      name={activeWinner.displayName}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-xs sm:text-sm text-stone-900 dark:text-stone-100 truncate">
                        {activeWinner.displayName}
                        {activeWinner.userId === preferredWinnerUserId ? ' (Bạn)' : ''}
                      </div>
                      <div className="text-[10px] sm:text-xs text-emerald-700 dark:text-emerald-400 font-medium leading-tight">
                        Trùng hàng ngang:{' '}
                        {activeWinner.winningRows.map((r) => r + 1).join(', ')}
                      </div>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold text-amber-700 dark:text-amber-400 tabular-nums shrink-0 whitespace-nowrap">
                    <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>+{activeWinner.coinsRewarded} xu vui</span>
                  </div>
                </div>

                <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold text-red-900 dark:text-amber-200 flex items-center justify-between gap-2 flex-wrap">
                  <span>Dãy số KINH:</span>
                  <span className="font-mono font-extrabold tabular-nums text-xs sm:text-sm">
                    {derivedNumbers.join(', ')}
                  </span>
                </div>
              </div>

              <div className="hidden sm:flex sm:flex-col sm:gap-2.5">
                {statsBlock}
                {waitingNotice}
                {actionButtons}
              </div>
            </div>

            {/* Trên mobile: thống kê, thông báo chờ và nút nằm gọn dưới tờ vé */}
            <div className="order-3 sm:hidden flex flex-col gap-1.5">
              {statsBlock}
              {waitingNotice}
              {actionButtons}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {statsBlock}
            {waitingNotice}
            {actionButtons}
          </div>
        )}
      </div>
    </div>
  );
}

interface EditNameModalProps {
  open: boolean;
  currentName: string;
  roomCode?: string | null;
  onClose: () => void;
}

export function EditNameModal({
  open,
  currentName,
  roomCode,
  onClose,
}: EditNameModalProps) {
  const { updateDisplayName, showToast } = useApp();
  const [nameInput, setNameInput] = useState(currentName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (open) {
      setNameInput(currentName);
      setError(null);
      setSaving(false);
    }
  }, [open, currentName]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (trimmed.length < 2) {
      setError('Tên hiển thị cần ít nhất 2 ký tự.');
      return;
    }
    if (trimmed.length > 40) {
      setError('Tên hiển thị tối đa 40 ký tự.');
      return;
    }
    if (trimmed === currentName) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateDisplayName(trimmed, roomCode);
      showToast(`Đã đổi tên thành "${trimmed}".`, 'success');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Không thể đổi tên lúc này.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-name-modal-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-4 sm:p-5 shadow-xl space-y-3.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Pencil className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="edit-name-modal-title"
                className="text-base font-bold text-stone-900 dark:text-stone-100"
              >
                Sửa tên hiển thị
              </h3>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                Chỉ đổi được khi không trong ván đấu đang chơi.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
            aria-label="Đóng hộp thoại sửa tên"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="edit-player-name-input"
            className="block text-xs font-medium text-stone-700 dark:text-stone-300"
          >
            Tên mới
          </label>
          <input
            id="edit-player-name-input"
            type="text"
            autoFocus
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              if (error) setError(null);
            }}
            maxLength={40}
            placeholder="Nhập tên hiển thị (2–40 ký tự)..."
            className="w-full h-10 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
          {error && (
            <p className="text-xs font-medium text-red-700 dark:text-red-400">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[38px] px-4 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{saving ? 'Đang lưu...' : 'Lưu tên'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

