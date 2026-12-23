import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bot,
  Coins,
  Globe,
  LogOut,
  Menu,
  Moon,
  Pencil,
  Plus,
  Sun,
  X,
} from 'lucide-react';
import { roomService } from '../services';
import { useApp } from '../store/AppContext';
import { markExplicitRoomLeave } from '../utils/activeRoomStorage';
import { cn } from '../utils/cn';
import { Avatar } from './Avatar';
import { LogoMark } from './Logo';
import { EditNameModal } from './Modals';

function extractActiveRoomCode(pathname: string): string | null {
  const match = pathname.match(/^\/rooms\/([^/]+)(?:\/play)?$/i);
  if (!match) return null;
  const code = match[1];
  if (!code || code.toLowerCase() === 'new') return null;
  return code.toUpperCase();
}

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    user,
    theme,
    toggleTheme,
    lang,
    setLang,
    t,
    botMode,
    toggleBotMode,
    toasts,
    dismissToast,
    showToast,
  } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [editNameOpen, setEditNameOpen] = useState(false);
  const [leavingRoom, setLeavingRoom] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const activeRoomCode = extractActiveRoomCode(location.pathname);
  const isInRoom = Boolean(activeRoomCode);
  const isPlayRoute = /^\/rooms\/[^/]+\/play$/i.test(location.pathname);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileMenuOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  const handleLeaveRoom = async () => {
    if (!activeRoomCode || leavingRoom) return;
    setLeavingRoom(true);
    markExplicitRoomLeave(activeRoomCode);
    try {
      await roomService.leaveRoom(activeRoomCode);
    } finally {
      setLeavingRoom(false);
      setMobileMenuOpen(false);
      navigate('/');
    }
  };

  const navLinks = [
    { to: '/', label: t.nav.home },
    { to: '/leaderboard', label: t.nav.leaderboard },
    { to: '/guide', label: t.nav.guide },
    { to: '/rules', label: t.nav.rules },
    ...(user?.role === 'Admin' ? [{ to: '/admin', label: t.nav.admin }] : []),
  ];

  return (
    <div
      className={cn(
        'flex flex-col bg-[#FBF7F0] text-[#1F1916] dark:bg-[#141110] dark:text-[#F5EFE6]',
        isPlayRoute
          ? 'h-dvh overflow-hidden'
          : 'h-dvh overflow-hidden md:h-auto md:min-h-screen md:overflow-visible'
      )}
    >
      {/* Thanh điều hướng chính (thu gọn chiều cao khi đang ở trong phòng chơi) */}
      <header className="shrink-0 sticky top-0 z-40 border-b border-stone-200/80 dark:border-stone-800 bg-[#FBF7F0]/95 dark:bg-[#141110]/95 backdrop-blur-md">
        <div
          className={cn(
            'mx-auto px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 transition-all',
            isInRoom ? 'max-w-[1320px] h-10 sm:h-12' : 'max-w-7xl h-12 sm:h-16'
          )}
        >
          {/* Vùng 1: Tên thương hiệu */}
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 rounded-lg"
          >
            <LogoMark className={isInRoom ? 'w-5 h-5 sm:w-6 sm:h-6' : 'w-6 h-6 sm:w-8 sm:h-8'} />
            <span
              className={cn(
                'font-display font-bold tracking-tight text-red-800 dark:text-amber-400 truncate',
                isInRoom ? 'text-sm sm:text-base' : 'text-base sm:text-xl'
              )}
            >
              {t.brandName}
            </span>
          </Link>

          {/* Vùng 2: Liên kết điều hướng chính */}
          <nav
            className="hidden md:flex items-center gap-5 text-sm font-medium"
            aria-label="Điều hướng chính"
          >
            {navLinks.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors',
                    isActive
                      ? 'border-red-700 text-red-800 dark:border-amber-400 dark:text-amber-300 font-semibold'
                      : 'border-transparent text-stone-700 hover:text-red-700 dark:text-stone-300 dark:hover:text-amber-300'
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          {/* Vùng 3: Chế độ Bot (Desktop), Tài khoản & Nút Tạo phòng / Rời phòng */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={botMode}
              onClick={toggleBotMode}
              className={cn(
                'hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[34px]',
                botMode
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
              )}
              title="Bật/tắt Chế độ Bot để test trên frontend"
            >
              <Bot className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Chế độ Bot</span>
              <span
                className={cn(
                  'w-2 h-2 rounded-full',
                  botMode ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-stone-400 dark:bg-stone-600'
                )}
              />
            </button>

            {user && (
              <div className="hidden sm:inline-flex items-center gap-0.5 rounded-xl pr-1 hover:bg-stone-200/50 dark:hover:bg-stone-800/50 transition-colors">
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-2 py-1 px-2 rounded-xl"
                >
                  <Avatar avatarId={user.avatarId} name={user.displayName} size="sm" />
                  <div className="text-left leading-tight">
                    <div className="text-xs sm:text-sm font-semibold max-w-[120px] truncate">
                      {user.displayName}
                    </div>
                    {!user.isGuest && !isInRoom && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-400 inline-flex items-center gap-1 tabular-nums">
                        <Coins className="w-3 h-3" aria-hidden="true" />
                        <span>{user.virtualCoins.toLocaleString('vi-VN')}</span>
                      </div>
                    )}
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    if (isPlayRoute) {
                      showToast(
                        'Không thể đổi tên khi ván đấu đang diễn ra. Hãy rời phòng hoặc chờ kết thúc ván.',
                        'warning'
                      );
                      return;
                    }
                    setEditNameOpen(true);
                  }}
                  aria-disabled={isPlayRoute}
                  title={
                    isPlayRoute
                      ? 'Không thể đổi tên khi đang trong ván chơi'
                      : 'Sửa tên hiển thị'
                  }
                  aria-label="Sửa tên hiển thị"
                  className={cn(
                    'w-7 h-7 rounded-lg inline-flex items-center justify-center transition-colors shrink-0',
                    isPlayRoute
                      ? 'text-stone-400 dark:text-stone-600 cursor-not-allowed'
                      : 'text-stone-600 dark:text-stone-300 hover:bg-stone-300/60 dark:hover:bg-stone-700/80 hover:text-red-700 dark:hover:text-amber-300'
                  )}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {isInRoom ? (
              user && (
                <button
                  type="button"
                  disabled={leavingRoom}
                  onClick={() => void handleLeaveRoom()}
                  className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-lg sm:rounded-xl bg-red-700 hover:bg-red-800 text-white text-[11px] sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[32px] sm:min-h-[36px]"
                >
                  <LogOut className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                  <span>{leavingRoom ? 'Đang rời...' : t.nav.leaveRoom}</span>
                </button>
              )
            ) : (
              <Link
                to="/rooms/new"
                className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{t.nav.createRoom}</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
              aria-label={mobileMenuOpen ? 'Đóng menu' : 'Mở menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Full-viewport Mobile Menu Overlay (gộp cả điều hướng chính & nội dung footer trên mobile) */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex flex-col bg-[#FBF7F0] dark:bg-[#141110] text-[#1F1916] dark:text-[#F5EFE6] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Menu điều hướng di động"
        >
          {/* Thanh trên cùng của menu toàn màn hình */}
          <div className="shrink-0 h-13 px-3 flex items-center justify-between border-b border-stone-200/80 dark:border-stone-800">
            <Link
              to="/"
              onClick={() => setMobileMenuOpen(false)}
              className="inline-flex items-center gap-2 min-w-0"
            >
              <LogoMark className="w-6 h-6" />
              <span className="font-display text-base font-bold tracking-tight text-red-800 dark:text-amber-400 truncate">
                {t.brandName}
              </span>
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
              aria-label="Đóng menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 px-4 py-4 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              {user && (
                <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-xs">
                  <Link
                    to="/profile"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center gap-2.5 min-w-0 flex-1"
                  >
                    <Avatar avatarId={user.avatarId} name={user.displayName} size="sm" />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm truncate">{user.displayName}</div>
                      <div className="text-xs text-stone-500 dark:text-stone-400">
                        {user.isGuest
                          ? 'Tên hiển thị phiên này'
                          : `${user.virtualCoins.toLocaleString('vi-VN')} ${t.common.coinsUnit}`}
                      </div>
                    </div>
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      if (isPlayRoute) {
                        showToast(
                          'Không thể đổi tên khi ván đấu đang diễn ra. Hãy rời phòng hoặc chờ kết thúc ván.',
                          'warning'
                        );
                        return;
                      }
                      setMobileMenuOpen(false);
                      setEditNameOpen(true);
                    }}
                    aria-disabled={isPlayRoute}
                    className={cn(
                      'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold shrink-0',
                      isPlayRoute
                        ? 'border-stone-200 dark:border-stone-800 text-stone-400 dark:text-stone-600 cursor-not-allowed'
                        : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                    )}
                  >
                    <Pencil className="w-3 h-3" aria-hidden="true" />
                    <span>Sửa tên</span>
                  </button>
                </div>
              )}

              <nav className="grid grid-cols-1 gap-1.5" aria-label="Liên kết chính">
                {navLinks.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'px-3.5 py-2.5 rounded-xl text-sm font-medium min-h-[42px] flex items-center transition-colors',
                        isActive
                          ? 'bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-amber-300 font-semibold'
                          : 'text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800'
                      )
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </nav>

              <div className="flex items-center gap-2 pt-1">
                {isInRoom ? (
                  user && (
                    <button
                      type="button"
                      disabled={leavingRoom}
                      onClick={() => void handleLeaveRoom()}
                      className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-700 text-white text-sm font-semibold px-3 whitespace-nowrap"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>{leavingRoom ? 'Đang rời...' : t.nav.leaveRoom}</span>
                    </button>
                  )
                ) : (
                  <Link
                    to="/rooms/new"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-700 text-white text-sm font-semibold px-3 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t.nav.createRoom}</span>
                  </Link>
                )}
              </div>
            </div>

            {/* Nội dung Footer & Chế độ Bot được đưa vào trong menu toggle trên mobile */}
            <div className="pt-4 border-t border-stone-200 dark:border-stone-800 space-y-4">
              <button
                type="button"
                role="switch"
                aria-checked={botMode}
                onClick={toggleBotMode}
                className={cn(
                  'w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors',
                  botMode
                    ? 'border-emerald-500 bg-emerald-50/80 dark:border-emerald-600 dark:bg-emerald-950/40'
                    : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900'
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={cn(
                      'w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                      botMode
                        ? 'bg-emerald-600 text-white'
                        : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300'
                    )}
                  >
                    <Bot className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-stone-900 dark:text-stone-100">
                      Chế độ Bot (Test Frontend)
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400 leading-snug">
                      {botMode
                        ? 'Đang bật: tự tạo 2 phòng Bot & thêm tối đa 4 Bot khi tạo phòng'
                        : 'Đang tắt: không có Bot hoạt động'}
                    </div>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className={cn(
                    'w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center',
                    botMode ? 'bg-emerald-600 justify-end' : 'bg-stone-300 dark:bg-stone-700 justify-start'
                  )}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                </span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs font-medium min-h-[40px]"
                  aria-label={
                    theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
                  }
                >
                  {theme === 'dark' ? (
                    <>
                      <Sun className="w-4 h-4 text-amber-400" />
                      <span>Giao diện sáng</span>
                    </>
                  ) : (
                    <>
                      <Moon className="w-4 h-4 text-stone-700" />
                      <span>Giao diện tối</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs font-medium min-h-[40px]"
                  aria-label="Đổi ngôn ngữ hiển thị"
                >
                  <Globe className="w-4 h-4" />
                  <span>{lang === 'vi' ? 'Tiếng Việt' : 'English'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-stone-600 dark:text-stone-400">
                <Link
                  to="/guide"
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:text-red-700 dark:hover:text-amber-300"
                >
                  {t.footer.guide}
                </Link>
                <Link
                  to="/rules"
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:text-red-700 dark:hover:text-amber-300"
                >
                  {t.footer.rules}
                </Link>
                <Link
                  to="/terms"
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:text-red-700 dark:hover:text-amber-300"
                >
                  {t.footer.terms}
                </Link>
                <Link
                  to="/privacy"
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:text-red-700 dark:hover:text-amber-300"
                >
                  {t.footer.privacy}
                </Link>
                <Link
                  to="/contact"
                  onClick={() => setMobileMenuOpen(false)}
                  className="hover:text-red-700 dark:hover:text-amber-300"
                >
                  {t.footer.contact}
                </Link>
              </div>

              <p className="text-xs font-medium text-stone-600 dark:text-stone-400">
                {t.footer.disclaimer}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main
        className={cn(
          'flex-1 min-h-0 flex flex-col',
          isPlayRoute ? 'overflow-hidden' : 'overflow-hidden md:overflow-visible'
        )}
      >
        {children}
      </main>

      {/* Footer chỉ hiển thị trên màn hình lớn (md+), đã chuyển vào menu toggle trên mobile */}
      {!isInRoom && (
        <footer className="hidden md:block border-t border-stone-200 dark:border-stone-800 bg-white/70 dark:bg-[#181412] mt-8 sm:mt-12">
          <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-5 sm:py-8 flex flex-col gap-4 sm:gap-6 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-display font-bold text-sm sm:text-base text-red-800 dark:text-amber-400">
                <LogoMark className="w-5 h-5 sm:w-6 sm:h-6" />
                <span>{t.brandName}</span>
              </div>
              <p className="text-xs sm:text-sm font-medium text-stone-700 dark:text-stone-300">
                {t.footer.disclaimer}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm text-stone-600 dark:text-stone-400">
              <Link to="/guide" className="hover:text-red-700 dark:hover:text-amber-300">
                {t.footer.guide}
              </Link>
              <Link to="/rules" className="hover:text-red-700 dark:hover:text-amber-300">
                {t.footer.rules}
              </Link>
              <Link to="/terms" className="hover:text-red-700 dark:hover:text-amber-300">
                {t.footer.terms}
              </Link>
              <Link to="/privacy" className="hover:text-red-700 dark:hover:text-amber-300">
                {t.footer.privacy}
              </Link>
              <Link to="/contact" className="hover:text-red-700 dark:hover:text-amber-300">
                {t.footer.contact}
              </Link>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={botMode}
                onClick={toggleBotMode}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors min-h-[40px]',
                  botMode
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800'
                )}
              >
                <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{botMode ? 'Chế độ Bot: Bật' : 'Chế độ Bot: Tắt'}</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg sm:rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800 min-h-[34px] sm:min-h-[40px]"
                aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span>Sáng</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-stone-700" />
                    <span>Tối</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg sm:rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800 min-h-[34px] sm:min-h-[40px]"
                aria-label="Đổi ngôn ngữ hiển thị"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{lang === 'vi' ? 'Tiếng Việt' : 'English'}</span>
              </button>
            </div>
          </div>
        </footer>
      )}

      {/* Toast stack */}
      <div
        className={cn(
          'fixed right-3 sm:right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-1.5rem)] sm:w-[calc(100%-2rem)] pointer-events-none',
          isInRoom ? 'bottom-14 md:bottom-4' : 'bottom-3 sm:bottom-4'
        )}
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              'pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-md border text-sm font-medium',
              toast.variant === 'error' &&
                'bg-red-700 text-white border-red-800',
              toast.variant === 'warning' &&
                'bg-amber-600 text-white border-amber-700',
              toast.variant === 'success' &&
                'bg-emerald-700 text-white border-emerald-800',
              toast.variant === 'info' &&
                'bg-stone-900 text-white border-stone-800 dark:bg-stone-100 dark:text-stone-900 dark:border-stone-300'
            )}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="p-1 rounded-lg opacity-80 hover:opacity-100"
              aria-label="Đóng thông báo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {user && (
        <EditNameModal
          open={editNameOpen}
          currentName={user.displayName}
          roomCode={activeRoomCode}
          onClose={() => setEditNameOpen(false)}
        />
      )}
    </div>
  );
}
