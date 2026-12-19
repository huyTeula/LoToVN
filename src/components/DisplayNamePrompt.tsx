import React, { useState } from 'react';
import { ArrowRight, UserRound, X } from 'lucide-react';
import { useApp } from '../store/AppContext';

interface DisplayNamePromptProps {
  title?: string;
  description?: string;
  submitLabel?: string;
  onSuccess?: (displayName: string) => void;
  onCancel?: () => void;
  mode?: 'inline' | 'modal';
}

/**
 * Biểu mẫu gọn nhẹ yêu cầu người chơi nhập tên hiển thị (không cần đăng nhập)
 * khi tạo phòng hoặc tham gia phòng mà chưa có tên.
 */
export function DisplayNamePrompt({
  title = 'Nhập tên hiển thị để chơi',
  description = 'Không cần đăng nhập — chỉ cần chọn tên để mọi người trong phòng nhận ra bạn.',
  submitLabel = 'Tiếp tục',
  onSuccess,
  onCancel,
  mode = 'inline',
}: DisplayNamePromptProps) {
  const { loginAsGuest, showToast } = useApp();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Tên hiển thị cần ít nhất 2 ký tự.');
      return;
    }
    if (trimmed.length > 30) {
      setError('Tên hiển thị tối đa 30 ký tự.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const created = await loginAsGuest({ displayName: trimmed });
      showToast(`Xin chào ${created.displayName}!`, 'success');
      onSuccess?.(created.displayName);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Không lưu được tên hiển thị.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const formCard = (
    <form
      onSubmit={handleSubmit}
      onClick={(e) => e.stopPropagation()}
      className="relative w-full max-w-md rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-5 sm:p-6 shadow-md space-y-4 text-left"
    >
      {mode === 'modal' && onCancel && (
        <button
          type="button"
          onClick={onCancel}
          aria-label="Đóng"
          className="absolute top-3 right-3 w-8 h-8 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center text-stone-500"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      <div className="flex items-start gap-3 pr-6">
        <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
          <UserRound className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="space-y-1 min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-bold text-stone-900 dark:text-stone-100 leading-snug">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
            {description}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs sm:text-sm text-red-800 dark:text-red-300"
        >
          {error}
        </div>
      )}

      <div className="space-y-1.5">
        <label
          htmlFor="player-display-name"
          className="block text-xs sm:text-sm font-medium text-stone-700 dark:text-stone-200"
        >
          Tên hiển thị
        </label>
        <input
          id="player-display-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="VD: Minh Anh, Cô Tư, Hoàng Nam..."
          maxLength={30}
          autoFocus
          className="w-full h-11 px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        {mode === 'modal' && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] px-4 rounded-xl border border-stone-300 dark:border-stone-700 text-sm font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            Hủy
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="flex-1 sm:flex-initial min-h-[42px] px-5 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <span>{submitting ? 'Đang lưu...' : submitLabel}</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </form>
  );

  if (mode === 'modal') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        onClick={onCancel}
      >
        {formCard}
      </div>
    );
  }

  return (
    <div className="w-full max-w-md mx-auto px-4 py-6 flex-1 min-h-0 flex flex-col justify-center items-center">
      {formCard}
    </div>
  );
}
