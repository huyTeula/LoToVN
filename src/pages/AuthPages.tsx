import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { LogIn, UserPlus, UserRound } from 'lucide-react';
import { USE_MOCK } from '../services';
import { useApp } from '../store/AppContext';
import { cn } from '../utils/cn';

export function LoginPage() {
  const { login, loginAsGuest, t, showToast } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect') || '/';

  const [mobileTab, setMobileTab] = useState<'account' | 'guest'>('account');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [guestName, setGuestName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guestError, setGuestError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !email.includes('@')) {
      setError('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }
    if (password.length < 6) {
      setError('Mật khẩu cần ít nhất 6 ký tự.');
      return;
    }

    setSubmitting(true);
    try {
      const user = await login({ email: email.trim(), password });
      showToast(`Chào mừng ${user.displayName} trở lại Phố Hội!`, 'success');
      navigate(redirect);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuestError(null);
    if (guestName.trim().length < 2) {
      setGuestError('Tên hiển thị tạm thời cần ít nhất 2 ký tự.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await loginAsGuest({ displayName: guestName.trim() });
      showToast(`Xin chào ${user.displayName}!`, 'info');
      navigate(redirect);
    } catch (err) {
      setGuestError(err instanceof Error ? err.message : 'Không thể vào chế độ khách.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-2.5 sm:py-10 flex-1 min-h-0 flex flex-col justify-center overflow-hidden md:overflow-visible">
      {/* Tab chuyển nhanh trên điện thoại để hiển thị gọn trong 1 màn hình */}
      <div className="md:hidden shrink-0 grid grid-cols-2 gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/70 mb-2.5">
        <button
          type="button"
          onClick={() => setMobileTab('account')}
          className={cn(
            'min-h-[34px] px-2 rounded-lg text-xs font-semibold transition-colors',
            mobileTab === 'account'
              ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
              : 'text-stone-600 dark:text-stone-300'
          )}
        >
          {t.auth.loginTitle}
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('guest')}
          className={cn(
            'min-h-[34px] px-2 rounded-lg text-xs font-semibold transition-colors',
            mobileTab === 'guest'
              ? 'bg-white dark:bg-stone-900 shadow-xs text-red-700 dark:text-amber-300'
              : 'text-stone-600 dark:text-stone-300'
          )}
        >
          {t.auth.guestTitle}
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-4 sm:gap-6 items-start">
        {/* Đăng nhập tài khoản */}
        <form
          onSubmit={handleLogin}
          className={cn(
            'rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-6 space-y-2.5 sm:space-y-5 shadow-sm',
            mobileTab !== 'account' && 'hidden md:block'
          )}
        >
          <div className="space-y-0.5 sm:space-y-1">
            <h1 className="font-display text-lg sm:text-2xl font-bold">{t.auth.loginTitle}</h1>
            <p className="text-[11px] sm:text-sm text-stone-500 dark:text-stone-400">
              Lưu lịch sử ván đấu, tích lũy xu vui và đua bảng xếp hạng.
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
            <label htmlFor="login-email" className="block text-xs sm:text-sm font-medium">
              {t.auth.email}
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ban@lotophohoi.vn"
              className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="login-password" className="block text-xs sm:text-sm font-medium">
              {t.auth.password}
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[38px] sm:min-h-[44px] rounded-xl bg-red-700 hover:bg-red-800 text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <LogIn className="w-4 h-4" />
            <span>{submitting ? 'Đang xử lý...' : t.auth.loginSubmit}</span>
          </button>

          <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 text-center">
            {t.auth.noAccount}{' '}
            <Link to="/register" className="font-semibold text-red-700 dark:text-amber-400 hover:underline">
              {t.auth.registerSubmit}
            </Link>
          </p>

          {USE_MOCK && (
            <div className="pt-2.5 sm:pt-4 border-t border-stone-200 dark:border-stone-800 space-y-1.5 sm:space-y-2">
              <div className="text-[11px] sm:text-xs font-semibold text-stone-500 dark:text-stone-400">
                {t.auth.demoAccounts}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEmail('linh@lotophohoi.vn');
                    setPassword('123456');
                  }}
                  className="min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-3 py-1 rounded-xl border border-stone-200 dark:border-stone-700 text-[11px] sm:text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800 text-left truncate"
                >
                  Người chơi (Mỹ Linh)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmail('admin@lotophohoi.vn');
                    setPassword('123456');
                  }}
                  className="min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-3 py-1 rounded-xl border border-stone-200 dark:border-stone-700 text-[11px] sm:text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800 text-left truncate"
                >
                  Quản trị viên (Admin)
                </button>
              </div>
            </div>
          )}
        </form>

        {/* Chơi khách */}
        <form
          onSubmit={handleGuest}
          className={cn(
            'rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-6 space-y-3 sm:space-y-5 shadow-sm',
            mobileTab !== 'guest' && 'hidden md:block'
          )}
        >
          <div className="space-y-0.5 sm:space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold">{t.auth.guestTitle}</h2>
            <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
              {t.auth.guestSubtitle}
            </p>
          </div>

          {guestError && (
            <div
              role="alert"
              className="p-2.5 sm:p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs sm:text-sm text-red-800 dark:text-red-300"
            >
              {guestError}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="guest-name" className="block text-xs sm:text-sm font-medium">
              Tên hiển thị tạm
            </label>
            <input
              id="guest-name"
              type="text"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              maxLength={24}
              placeholder={t.auth.guestNamePlaceholder}
              className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[38px] sm:min-h-[44px] rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 hover:opacity-90"
          >
            <UserRound className="w-4 h-4" />
            <span>{t.auth.guestSubmit}</span>
          </button>
        </form>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { register, t, showToast } = useApp();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (displayName.trim().length < 2) {
      setError('Tên hiển thị cần ít nhất 2 ký tự.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Địa chỉ email không hợp lệ.');
      return;
    }
    if (password.length < 6) {
      setError('Mật khẩu cần tối thiểu 6 ký tự.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await register({
        email: email.trim(),
        password,
        displayName: displayName.trim(),
      });
      showToast(
        `Đăng ký thành công! Bạn được tặng ${created.virtualCoins} xu vui.`,
        'success'
      );
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng ký thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto px-3 sm:px-6 py-2 sm:py-10 flex-1 min-h-0 flex flex-col justify-center overflow-hidden md:overflow-visible">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-6 space-y-2.5 sm:space-y-4 shadow-sm"
      >
        <div className="space-y-0.5 sm:space-y-1">
          <h1 className="font-display text-lg sm:text-2xl font-bold">{t.auth.registerTitle}</h1>
          <p className="text-[11px] sm:text-sm text-stone-500 dark:text-stone-400">
            Miễn phí 100%, nhận ngay 500 xu vui khi tham gia lần đầu.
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

        <div className="space-y-0.5 sm:space-y-1">
          <label htmlFor="reg-name" className="block text-xs sm:text-sm font-medium">
            {t.auth.displayName}
          </label>
          <input
            id="reg-name"
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={32}
            placeholder="Ví dụ: Cô Tư Sài Gòn"
            className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
          />
        </div>

        <div className="space-y-0.5 sm:space-y-1">
          <label htmlFor="reg-email" className="block text-xs sm:text-sm font-medium">
            {t.auth.email}
          </label>
          <input
            id="reg-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ban@example.com"
            className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
          />
        </div>

        <div className="space-y-0.5 sm:space-y-1">
          <label htmlFor="reg-pass" className="block text-xs sm:text-sm font-medium">
            {t.auth.password}
          </label>
          <input
            id="reg-pass"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Tối thiểu 6 ký tự"
            className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
          />
        </div>

        <div className="space-y-0.5 sm:space-y-1">
          <label htmlFor="reg-confirm" className="block text-xs sm:text-sm font-medium">
            {t.auth.confirmPassword}
          </label>
          <input
            id="reg-confirm"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Nhập lại mật khẩu"
            className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[38px] sm:min-h-[44px] rounded-xl bg-red-700 hover:bg-red-800 text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <UserPlus className="w-4 h-4" />
          <span>{submitting ? 'Đang tạo tài khoản...' : t.auth.registerSubmit}</span>
        </button>

        <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 text-center">
          {t.auth.hasAccount}{' '}
          <Link to="/login" className="font-semibold text-red-700 dark:text-amber-400 hover:underline">
            {t.auth.loginSubmit}
          </Link>
        </p>
      </form>
    </div>
  );
}
