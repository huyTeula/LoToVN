import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, PlusCircle } from 'lucide-react';
import { DisplayNamePrompt } from '../components/DisplayNamePrompt';
import {
  getFirebaseAnonAuthStatus,
  isFirebaseConfigured,
  roomService,
} from '../services';
import { useApp } from '../store/AppContext';
import type { CallMode, CallSpeed } from '../types';

export function CreateRoomPage() {
  const { user, t, showToast } = useApp();
  const navigate = useNavigate();

  const [name, setName] = useState(
    user ? `Phòng vui của ${user.displayName}` : 'Phòng Lô Tô Hội Xuân'
  );
  const [nameEdited, setNameEdited] = useState(false);
  const [isPublic, setIsPublic] = useState(true);
  const [password, setPassword] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(10);
  const [maxPlayersInput, setMaxPlayersInput] = useState('10');
  const [maxWinners, setMaxWinners] = useState(1);
  const [maxWinnersInput, setMaxWinnersInput] = useState('1');
  const [callSpeed, setCallSpeed] = useState<CallSpeed>('medium');
  const [callMode, setCallMode] = useState<CallMode>('manual');
  const [kickOnFalseKinh, setKickOnFalseKinh] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user && !nameEdited) {
      setName(`Phòng vui của ${user.displayName}`);
    }
  }, [user, nameEdited]);

  if (!user) {
    return (
      <DisplayNamePrompt
        title="Nhập tên hiển thị để tạo phòng"
        description="Không cần đăng nhập — tên này sẽ hiển thị với vai trò Chủ phòng."
        submitLabel="Tiếp tục tạo phòng"
      />
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 3) {
      setError('Tên phòng cần ít nhất 3 ký tự.');
      return;
    }
    const parsedMax = Number.parseInt(maxPlayersInput.trim(), 10);
    if (Number.isNaN(parsedMax) || parsedMax < 2 || parsedMax > 200) {
      setError('Số người tối đa phải từ 2 đến 200.');
      return;
    }
    const maxAllowedWinners = Math.max(1, Math.min(200, parsedMax - 1));
    const parsedMaxWinners = Number.parseInt(maxWinnersInput.trim(), 10);
    if (
      Number.isNaN(parsedMaxWinners) ||
      parsedMaxWinners < 1 ||
      parsedMaxWinners > maxAllowedWinners
    ) {
      setError(
        `Giới hạn người KINH phải từ 1 đến ${maxAllowedWinners} (tối đa bằng số người chơi không tính chủ phòng).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const detail = await roomService.createRoom({
        name: name.trim(),
        isPublic,
        password: password.trim() || undefined,
        maxPlayers: parsedMax,
        maxWinners: parsedMaxWinners,
        callSpeed,
        callMode,
        kickOnFalseKinh,
      });
      const authStatus = getFirebaseAnonAuthStatus();
      if (isFirebaseConfigured && authStatus !== 'ready') {
        showToast(
          authStatus === 'disabled'
            ? `Đã tạo phòng ${detail.room.code} tạm trên máy — chưa bật Anonymous Auth trên Firebase nên chưa lưu lên cloud.`
            : `Đã tạo phòng ${detail.room.code} tạm trên máy — chưa kết nối được Firebase.`,
          'info'
        );
      } else {
        showToast(`Đã tạo phòng ${detail.room.code}!`, 'success');
      }
      navigate(`/rooms/${detail.room.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo phòng.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto px-3 sm:px-6 py-2 sm:py-8 flex-1 min-h-0 flex flex-col justify-center overflow-hidden md:overflow-visible">
      <div className="shrink-0 mb-1.5 sm:mb-5">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-stone-600 dark:text-stone-400 hover:text-red-700"
        >
          <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          <span>Quay lại trang chủ</span>
        </Link>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3 sm:p-8 space-y-2.5 sm:space-y-6 shadow-sm"
      >
        <div>
          <h1 className="font-display text-lg sm:text-2xl font-bold">{t.room.createTitle}</h1>
          <p className="hidden sm:block text-sm text-stone-500 dark:text-stone-400 mt-1">
            Khi tạo phòng, bạn là Chủ phòng điều phối &amp; hô số (không nhận tờ Lô Tô). Tùy chỉnh tốc độ, số người và chế độ hô tay hoặc tự động.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-2 sm:p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs sm:text-sm text-red-800 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="room-name" className="block text-xs sm:text-sm font-medium">
            {t.room.roomName}
          </label>
          <input
            id="room-name"
            type="text"
            value={name}
            onChange={(e) => {
              setNameEdited(true);
              setName(e.target.value);
            }}
            maxLength={48}
            className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:gap-4">
          <div className="space-y-1">
            <span className="block text-xs sm:text-sm font-medium">{t.room.visibility}</span>
            <div className="grid grid-cols-2 gap-1 p-0.5 sm:p-1 rounded-xl bg-stone-100 dark:bg-stone-900">
              <button
                type="button"
                onClick={() => setIsPublic(true)}
                className={`min-h-[32px] sm:min-h-[40px] rounded-lg text-[11px] sm:text-xs font-semibold transition-colors ${
                  isPublic
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-xs'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                Công khai
              </button>
              <button
                type="button"
                onClick={() => setIsPublic(false)}
                className={`min-h-[32px] sm:min-h-[40px] rounded-lg text-[11px] sm:text-xs font-semibold transition-colors ${
                  !isPublic
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-xs'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                Riêng tư
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="room-password" className="block text-xs sm:text-sm font-medium truncate">
              Mật khẩu (tùy chọn)
            </label>
            <input
              id="room-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Không khóa"
              className="w-full h-9 sm:h-11 px-2.5 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-4 items-end">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label htmlFor="max-players" className="block text-[11px] sm:text-sm font-medium truncate">
                {t.room.maxPlayers}
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={3}
                value={maxPlayersInput}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
                  setMaxPlayersInput(digits);
                  if (digits !== '') {
                    const parsed = Number.parseInt(digits, 10);
                    if (!Number.isNaN(parsed)) {
                      const clamped = Math.max(2, Math.min(200, parsed));
                      setMaxPlayers(clamped);
                      const nextMaxAllowed = Math.max(1, Math.min(200, clamped - 1));
                      if (maxWinners > nextMaxAllowed) {
                        setMaxWinners(nextMaxAllowed);
                        setMaxWinnersInput(String(nextMaxAllowed));
                      }
                    }
                  }
                }}
                onBlur={() => {
                  const parsed = Number.parseInt(maxPlayersInput, 10);
                  const clamped = Number.isNaN(parsed)
                    ? 10
                    : Math.max(2, Math.min(200, parsed));
                  setMaxPlayers(clamped);
                  setMaxPlayersInput(String(clamped));
                  const nextMaxAllowed = Math.max(1, Math.min(200, clamped - 1));
                  if (maxWinners > nextMaxAllowed) {
                    setMaxWinners(nextMaxAllowed);
                    setMaxWinnersInput(String(nextMaxAllowed));
                  }
                }}
                placeholder="2-200"
                aria-label="Nhập số người tối đa"
                className="w-16 sm:w-20 h-8 sm:h-9 px-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm font-bold text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
            <input
              id="max-players"
              type="range"
              min={2}
              max={200}
              value={maxPlayers}
              onChange={(e) => {
                const next = Number(e.target.value);
                setMaxPlayers(next);
                setMaxPlayersInput(String(next));
                const nextMaxAllowed = Math.max(1, Math.min(200, next - 1));
                if (maxWinners > nextMaxAllowed) {
                  setMaxWinners(nextMaxAllowed);
                  setMaxWinnersInput(String(nextMaxAllowed));
                }
              }}
              className="w-full accent-red-700 h-7 sm:h-9"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label htmlFor="max-winners" className="block text-[11px] sm:text-sm font-medium truncate">
                Giới hạn KINH
              </label>
              <input
                id="max-winners"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={3}
                value={maxWinnersInput}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
                  setMaxWinnersInput(digits);
                  if (digits !== '') {
                    const parsed = Number.parseInt(digits, 10);
                    if (!Number.isNaN(parsed)) {
                      const maxAllowed = Math.max(1, Math.min(200, maxPlayers - 1));
                      setMaxWinners(Math.max(1, Math.min(maxAllowed, parsed)));
                    }
                  }
                }}
                onBlur={() => {
                  const maxAllowed = Math.max(1, Math.min(200, maxPlayers - 1));
                  const parsed = Number.parseInt(maxWinnersInput, 10);
                  const clamped = Number.isNaN(parsed)
                    ? 1
                    : Math.max(1, Math.min(maxAllowed, parsed));
                  setMaxWinners(clamped);
                  setMaxWinnersInput(String(clamped));
                }}
                placeholder={`1-${Math.max(1, Math.min(200, maxPlayers - 1))}`}
                aria-label="Nhập số lượng người tối đa được KINH"
                className="w-full h-9 sm:h-11 px-2.5 sm:px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm font-bold text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="call-speed" className="block text-[11px] sm:text-sm font-medium truncate">
                {t.room.callSpeed}
              </label>
              <select
                id="call-speed"
                value={callSpeed}
                onChange={(e) => setCallSpeed(e.target.value as CallSpeed)}
                className="w-full h-9 sm:h-11 px-2 sm:px-3 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
              >
                <option value="slow">{t.room.speedSlow}</option>
                <option value="medium">{t.room.speedMedium}</option>
                <option value="fast">{t.room.speedFast}</option>
              </select>
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <span className="block text-xs sm:text-sm font-medium">{t.room.callMode}</span>
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setCallMode('manual')}
              className={`p-2 sm:p-3.5 rounded-xl border text-left transition-colors ${
                callMode === 'manual'
                  ? 'border-red-700 bg-red-50/70 dark:bg-red-950/30 dark:border-amber-500'
                  : 'border-stone-200 dark:border-stone-700'
              }`}
            >
              <div className="font-semibold text-xs sm:text-sm">{t.room.modeManual}</div>
              <div className="text-[10px] sm:text-xs text-stone-500 dark:text-stone-400 mt-0.5 leading-tight line-clamp-2">
                Chủ phòng chọn từng số 1–90.
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCallMode('auto')}
              className={`p-2 sm:p-3.5 rounded-xl border text-left transition-colors ${
                callMode === 'auto'
                  ? 'border-red-700 bg-red-50/70 dark:bg-red-950/30 dark:border-amber-500'
                  : 'border-stone-200 dark:border-stone-700'
              }`}
            >
              <div className="font-semibold text-xs sm:text-sm">{t.room.modeAuto}</div>
              <div className="text-[10px] sm:text-xs text-stone-500 dark:text-stone-400 mt-0.5 leading-tight line-clamp-2">
                Máy tự quay số theo tốc độ.
              </div>
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={kickOnFalseKinh}
            onChange={(e) => setKickOnFalseKinh(e.target.checked)}
            className="w-4 h-4 sm:w-5 sm:h-5 rounded accent-red-700"
          />
          <span className="text-xs sm:text-sm font-medium">{t.room.kickOnFalseKinh}</span>
        </label>

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[38px] sm:min-h-[48px] rounded-xl bg-red-700 hover:bg-red-800 text-white font-semibold text-xs sm:text-base inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <PlusCircle className="w-4 h-4 sm:w-5 sm:h-5" />
          <span>{submitting ? 'Đang tạo phòng...' : t.room.createSubmit}</span>
        </button>
      </form>
    </div>
  );
}
