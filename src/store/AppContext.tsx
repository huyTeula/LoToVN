import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { getDictionary, type TranslationDict } from '../data/i18n';
import { authService } from '../services';
import { BOT_MODE_CHANGED_EVENT, isBotModeEnabled } from '../services/botScript';
import { setBotModeScriptEnabled } from '../services/mockDatabase';
import {
  clearActiveRoomSession,
  clearExplicitRoomLeave,
} from '../utils/activeRoomStorage';
import type {
  GuestLoginRequest,
  LanguageCode,
  LoginRequest,
  RegisterRequest,
  ThemeMode,
  User,
} from '../types';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface AppContextValue {
  user: User | null;
  isAuthLoading: boolean;
  refreshUser: () => Promise<void>;
  login: (req: LoginRequest) => Promise<User>;
  register: (req: RegisterRequest) => Promise<User>;
  loginAsGuest: (req: GuestLoginRequest) => Promise<User>;
  updateDisplayName: (newDisplayName: string, currentRoomCode?: string | null) => Promise<User>;
  logout: () => Promise<void>;

  theme: ThemeMode;
  toggleTheme: () => void;

  lang: LanguageCode;
  setLang: (lang: LanguageCode) => void;
  t: TranslationDict;

  soundEnabled: boolean;
  setSoundEnabled: (v: boolean) => void;
  voiceEnabled: boolean;
  setVoiceEnabled: (v: boolean) => void;
  volume: number;
  setVolume: (v: number) => void;
  confirmBeforeKinh: boolean;
  setConfirmBeforeKinh: (v: boolean) => void;

  botMode: boolean;
  setBotMode: (enabled: boolean) => void;
  toggleBotMode: () => void;

  toasts: ToastItem[];
  showToast: (message: string, variant?: ToastVariant) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const PREFS_KEY = 'loto_pho_hoi_prefs_v1';

interface StoredPrefs {
  theme?: ThemeMode;
  lang?: LanguageCode;
  soundEnabled?: boolean;
  voiceEnabled?: boolean;
  volume?: number;
  confirmBeforeKinh?: boolean;
}

function readStoredPrefs(): StoredPrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    return raw ? (JSON.parse(raw) as StoredPrefs) : {};
  } catch {
    return {};
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const initialPrefs = useMemo(() => readStoredPrefs(), []);

  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [theme, setTheme] = useState<ThemeMode>(initialPrefs.theme ?? 'light');
  const [lang, setLangState] = useState<LanguageCode>(initialPrefs.lang ?? 'vi');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(
    initialPrefs.soundEnabled ?? true
  );
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(
    initialPrefs.voiceEnabled ?? true
  );
  const [volume, setVolume] = useState<number>(initialPrefs.volume ?? 0.8);
  const [confirmBeforeKinh, setConfirmBeforeKinh] = useState<boolean>(
    initialPrefs.confirmBeforeKinh ?? true
  );
  const [botMode, setBotModeState] = useState<boolean>(() => isBotModeEnabled());
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBotModeChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean }>).detail;
      if (typeof detail?.enabled === 'boolean') {
        setBotModeState(detail.enabled);
      } else {
        setBotModeState(isBotModeEnabled());
      }
    };
    window.addEventListener(BOT_MODE_CHANGED_EVENT, onBotModeChange);
    return () => {
      window.removeEventListener(BOT_MODE_CHANGED_EVENT, onBotModeChange);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const payload: StoredPrefs = {
        theme,
        lang,
        soundEnabled,
        voiceEnabled,
        volume,
        confirmBeforeKinh,
      };
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(payload));
    } catch {
      // Bỏ qua lỗi lưu preferences
    }
  }, [theme, lang, soundEnabled, voiceEnabled, volume, confirmBeforeKinh]);

  const refreshUser = useCallback(async () => {
    try {
      const current = await authService.getCurrentUser();
      setUser(current);
    } catch {
      setUser(null);
    } finally {
      setIsAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      const id = `toast_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 3600);
    },
    [dismissToast]
  );

  const login = useCallback(async (req: LoginRequest) => {
    const res = await authService.login(req);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (req: RegisterRequest) => {
    const res = await authService.register(req);
    setUser(res.user);
    return res.user;
  }, []);

  const loginAsGuest = useCallback(async (req: GuestLoginRequest) => {
    const res = await authService.loginAsGuest(req);
    setUser(res.user);
    return res.user;
  }, []);

  const updateDisplayName = useCallback(
    async (newDisplayName: string, currentRoomCode?: string | null) => {
      const updated = await authService.updateDisplayName(newDisplayName, currentRoomCode);
      setUser(updated);
      return updated;
    },
    []
  );

  const logout = useCallback(async () => {
    await authService.logout();
    clearActiveRoomSession();
    clearExplicitRoomLeave();
    setUser(null);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const setLang = useCallback((next: LanguageCode) => {
    setLangState(next);
  }, []);

  const setBotMode = useCallback(
    (enabled: boolean) => {
      setBotModeScriptEnabled(enabled);
      setBotModeState(enabled);
      showToast(
        enabled
          ? 'Đã bật Chế độ Bot: đã tạo 2 phòng Bot và mở thêm tối đa 4 Bot cho phòng tự tạo.'
          : 'Đã tắt Chế độ Bot: toàn bộ Bot đã ngừng hoạt động.',
        enabled ? 'success' : 'info'
      );
    },
    [showToast]
  );

  const toggleBotMode = useCallback(() => {
    setBotMode(!botMode);
  }, [botMode, setBotMode]);

  const t = useMemo(() => getDictionary(lang), [lang]);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      isAuthLoading,
      refreshUser,
      login,
      register,
      loginAsGuest,
      updateDisplayName,
      logout,
      theme,
      toggleTheme,
      lang,
      setLang,
      t,
      soundEnabled,
      setSoundEnabled,
      voiceEnabled,
      setVoiceEnabled,
      volume,
      setVolume,
      confirmBeforeKinh,
      setConfirmBeforeKinh,
      botMode,
      setBotMode,
      toggleBotMode,
      toasts,
      showToast,
      dismissToast,
    }),
    [
      user,
      isAuthLoading,
      refreshUser,
      login,
      register,
      loginAsGuest,
      updateDisplayName,
      logout,
      theme,
      toggleTheme,
      lang,
      setLang,
      t,
      soundEnabled,
      voiceEnabled,
      volume,
      confirmBeforeKinh,
      botMode,
      setBotMode,
      toggleBotMode,
      toasts,
      showToast,
      dismissToast,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
