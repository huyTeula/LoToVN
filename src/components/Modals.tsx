import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Coins,
  Flag,
  LogOut,
  Power,
  RotateCcw,
  WifiOff,
  X,
} from 'lucide-react';
import { profileService } from '../services';
import { useApp } from '../store/AppContext';
import type { ReportReason, RoundSummary } from '../types';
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
  summary: RoundSummary | null;
  isHost: boolean;
  isBotHost?: boolean;
  onNewRound: () => void;
  onCloseRoom: () => void;
  onLeaveRoom: () => void;
}

export function VictoryModal({
  summary,
  isHost,
  isBotHost = false,
  onNewRound,
  onCloseRoom,
  onLeaveRoom,
}: VictoryModalProps) {
  if (!summary) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="victory-title"
    >
      <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-2xl bg-[#FFFDF7] dark:bg-[#1F1A18] border-2 border-amber-500 p-3.5 sm:p-7 shadow-xl gap-3 sm:gap-5 overflow-hidden">
        <div className="shrink-0 text-center space-y-1 sm:space-y-2">
          <div className="w-10 h-10 sm:w-14 sm:h-14 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <Award className="w-5 h-5 sm:w-8 sm:h-8" aria-hidden="true" />
          </div>
          <h2
            id="victory-title"
            className="font-display text-lg sm:text-3xl font-bold text-red-800 dark:text-amber-300"
          >
            {summary.winners.length > 0
              ? 'Đã có người chơi KINH!'
              : 'Ván đấu đã kết thúc'}
          </h2>
        </div>

        {/* Danh sách tất cả người thắng kèm dãy số KINH */}
        {summary.winners.length > 0 && (
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3 sm:space-y-4 pr-0.5">
            {summary.winners.map((winner) => {
              const userTickets = summary.winningTicketsByUser[winner.userId] ?? [];
              const winningTicket = userTickets.find(
                (t) => t.id === winner.ticketId
              );
              const firstRowIdx = winner.winningRows[0] ?? 0;
              const derivedNumbers =
                winner.winningNumbers && winner.winningNumbers.length > 0
                  ? winner.winningNumbers
                  : (winningTicket?.grid[firstRowIdx] ?? [])
                      .filter((n): n is number => n !== null)
                      .sort((a, b) => a - b);

              return (
                <div
                  key={`${winner.userId}-${winner.ticketId}`}
                  className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900/70 p-3 sm:p-4 space-y-3 sm:space-y-4"
                >
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3 py-2 text-xs sm:text-sm font-semibold text-red-900 dark:text-amber-200">
                    Người chơi{' '}
                    <span className="font-extrabold">{winner.displayName}</span> đã Kinh
                    với dãy số{' '}
                    <span className="font-mono font-extrabold tabular-nums">
                      {derivedNumbers.join(', ')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2.5 sm:gap-3">
                      <Avatar
                        avatarId={winner.avatarId}
                        name={winner.displayName}
                        size="sm"
                      />
                      <div>
                        <div className="font-bold text-sm sm:text-base text-stone-900 dark:text-stone-100">
                          {winner.displayName}
                        </div>
                        <div className="text-[11px] sm:text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                          Trùng hàng ngang:{' '}
                          {winner.winningRows.map((r) => r + 1).join(', ')}
                        </div>
                      </div>
                    </div>
                    <div className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                      <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                      <span>+{winner.coinsRewarded} xu vui</span>
                    </div>
                  </div>

                  {winningTicket && (
                    <div className="max-w-md mx-auto">
                      <LotoTicket
                        ticket={winningTicket}
                        index={0}
                        calledNumbers={summary.calledNumbers}
                        markedNumbers={new Set(summary.calledNumbers)}
                        markMode="auto"
                        winningRows={winner.winningRows}
                        interactive={false}
                        compact
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Thống kê nhanh */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center pt-1">
          <div className="p-2 sm:p-3 rounded-xl bg-stone-100 dark:bg-stone-800/80">
            <div className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">Số đã hô</div>
            <div className="text-base sm:text-lg font-bold tabular-nums">{summary.totalCalled}</div>
          </div>
          <div className="p-2 sm:p-3 rounded-xl bg-stone-100 dark:bg-stone-800/80">
            <div className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">Người thắng</div>
            <div className="text-base sm:text-lg font-bold tabular-nums">{summary.winners.length}</div>
          </div>
          <div className="p-2 sm:p-3 rounded-xl bg-stone-100 dark:bg-stone-800/80">
            <div className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">Số cuối</div>
            <div className="text-base sm:text-lg font-bold tabular-nums">
              {summary.calledNumbers[summary.calledNumbers.length - 1] ?? '--'}
            </div>
          </div>
        </div>

        {!isHost && (
          <div className="rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-100/80 dark:bg-stone-900/70 px-3.5 py-2.5 text-center text-xs sm:text-sm font-medium text-stone-700 dark:text-stone-300">
            {isBotHost
              ? 'Chủ phòng Bot đã tạm dừng ván đấu. Bạn có thể bắt đầu lại ván mới hoặc rời phòng.'
              : 'Đang đợi chủ phòng phản hồi (bắt đầu lại ván mới hoặc kết thúc phòng chơi)...'}
          </div>
        )}

        <div className="grid grid-cols-2 sm:flex sm:flex-row items-center justify-end gap-2 sm:gap-3 pt-1 sm:pt-2">
          {isHost ? (
            <>
              <button
                type="button"
                onClick={onCloseRoom}
                className="w-full sm:w-auto min-h-[38px] sm:min-h-[44px] px-3.5 sm:px-5 py-2 rounded-xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
              >
                <Power className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Kết thúc phòng chơi</span>
              </button>

              <button
                type="button"
                onClick={onNewRound}
                className="w-full sm:w-auto min-h-[38px] sm:min-h-[44px] px-4 sm:px-6 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Bắt đầu lại</span>
              </button>
            </>
          ) : isBotHost ? (
            <>
              <button
                type="button"
                onClick={onLeaveRoom}
                className="w-full sm:w-auto min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 py-2 rounded-xl border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Rời phòng</span>
              </button>

              <button
                type="button"
                onClick={onNewRound}
                className="w-full sm:w-auto min-h-[38px] sm:min-h-[44px] px-4 sm:px-6 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>Ván mới (Bot)</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onLeaveRoom}
              className="col-span-2 w-full sm:w-auto min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 py-2 rounded-xl border border-stone-300 dark:border-stone-700 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Rời phòng</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
