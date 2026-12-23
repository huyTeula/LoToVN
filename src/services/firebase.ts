import { initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
  initializeAppCheck,
  type AppCheck,
} from 'firebase/app-check';
import {
  getAuth,
  signInAnonymously,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import appletConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

interface AppletFirebaseConfig {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

const isTestEnv = import.meta.env.MODE === 'test';
const rawAppletConfig = appletConfig as AppletFirebaseConfig;

function readEnvString(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

const envOverride: AppletFirebaseConfig = {
  apiKey: readEnvString(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: readEnvString(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: readEnvString(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: readEnvString(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: readEnvString(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: readEnvString(import.meta.env.VITE_FIREBASE_APP_ID),
  firestoreDatabaseId: readEnvString(import.meta.env.VITE_FIREBASE_DATABASE_ID),
};

// Không trộn cấu hình giữa 2 project Firebase khác nhau:
// Nếu người dùng truyền biến môi trường VITE_FIREBASE_*, chỉ dùng bộ cấu hình đó
// (để trống VITE_FIREBASE_DATABASE_ID sẽ dùng database "(default)" của project riêng).
const hasEnvOverride = Boolean(
  envOverride.projectId || envOverride.apiKey || envOverride.appId
);

const resolvedConfig: FirebaseOptions & { firestoreDatabaseId?: string } =
  hasEnvOverride
    ? {
        apiKey: envOverride.apiKey,
        authDomain: envOverride.authDomain,
        projectId: envOverride.projectId,
        storageBucket: envOverride.storageBucket,
        messagingSenderId: envOverride.messagingSenderId,
        appId: envOverride.appId,
        firestoreDatabaseId: envOverride.firestoreDatabaseId ?? '',
      }
    : {
        apiKey: rawAppletConfig.apiKey,
        authDomain: rawAppletConfig.authDomain,
        projectId: rawAppletConfig.projectId,
        storageBucket: rawAppletConfig.storageBucket,
        messagingSenderId: rawAppletConfig.messagingSenderId,
        appId: rawAppletConfig.appId,
        firestoreDatabaseId: rawAppletConfig.firestoreDatabaseId ?? '',
      };

export const isFirebaseConfigured = Boolean(
  !isTestEnv &&
    resolvedConfig.apiKey &&
    resolvedConfig.projectId &&
    resolvedConfig.appId &&
    resolvedConfig.projectId !== 'remixed-project-id'
);

if (typeof window !== 'undefined' && !isTestEnv && hasEnvOverride && !isFirebaseConfigured) {
  console.warn(
    'Cấu hình VITE_FIREBASE_* chưa đầy đủ (cần tối thiểu API_KEY, PROJECT_ID và APP_ID).'
  );
}

export const FIREBASE_PROJECT_ID = resolvedConfig.projectId ?? '';
export const FIRESTORE_DATABASE_ID = resolvedConfig.firestoreDatabaseId ?? '';

const app = isFirebaseConfigured ? initializeApp(resolvedConfig) : null;

const appCheckSiteKey = readEnvString(import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY);
const appCheckProviderType = (
  readEnvString(import.meta.env.VITE_FIREBASE_APP_CHECK_PROVIDER) ?? 'enterprise'
).toLowerCase();
const appCheckDebugEnabled =
  import.meta.env.DEV &&
  readEnvString(import.meta.env.VITE_FIREBASE_APP_CHECK_DEBUG) === 'true';

let initializedAppCheck: AppCheck | null = null;
if (typeof window !== 'undefined' && !isTestEnv && app && appCheckSiteKey) {
  try {
    if (appCheckDebugEnabled) {
      (window as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    initializedAppCheck = initializeAppCheck(app, {
      provider:
        appCheckProviderType === 'v3'
          ? new ReCaptchaV3Provider(appCheckSiteKey)
          : new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('Không khởi tạo được Firebase App Check:', err);
  }
}

export const appCheck: AppCheck | null = initializedAppCheck;
export const isAppCheckEnabled = Boolean(initializedAppCheck);

/**
 * Luôn truyền firestoreDatabaseId rõ ràng theo cấu hình dự án AI Studio
 * (nếu dự án người dùng tự tạo chỉ có database mặc định "(default)" thì để trống VITE_FIREBASE_DATABASE_ID).
 */
export const db: Firestore | null = app
  ? FIRESTORE_DATABASE_ID
    ? getFirestore(app, FIRESTORE_DATABASE_ID)
    : getFirestore(app)
  : null;

export const auth = app ? getAuth(app) : null;

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (!db || typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.toLowerCase().includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined' && isFirebaseConfigured) {
  void testConnection();
}

export type FirebaseAnonAuthStatus =
  | 'unknown'
  | 'ready'
  | 'disabled'
  | 'unavailable';

let anonAuthStatus: FirebaseAnonAuthStatus = isFirebaseConfigured
  ? 'unknown'
  : 'unavailable';
let pendingAuthPromise: Promise<FirebaseUser | null> | null = null;

export function getFirebaseAnonAuthStatus(): FirebaseAnonAuthStatus {
  return anonAuthStatus;
}

/**
 * Đăng nhập ẩn danh âm thầm (không có giao diện login) để Firestore nhận diện đúng
 * chủ phòng / người chơi và bảo vệ quyền chỉnh sửa phòng.
 */
export async function ensureAnonymousAuth(): Promise<FirebaseUser | null> {
  if (!auth || !isFirebaseConfigured) {
    anonAuthStatus = 'unavailable';
    return null;
  }
  if (auth.currentUser) {
    anonAuthStatus = 'ready';
    return auth.currentUser;
  }
  if (anonAuthStatus === 'disabled') {
    return null;
  }
  if (!pendingAuthPromise) {
    pendingAuthPromise = signInAnonymously(auth)
      .then((cred) => {
        anonAuthStatus = 'ready';
        return cred.user;
      })
      .catch((err: unknown) => {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (
          code === 'auth/operation-not-allowed' ||
          code === 'auth/admin-restricted-operation'
        ) {
          anonAuthStatus = 'disabled';
          console.warn(
            'Firebase Anonymous Auth chưa được bật trong Firebase Console (Authentication -> Sign-in method -> Anonymous).'
          );
        } else {
          console.warn('Không khởi tạo được phiên Firebase ẩn danh:', err);
        }
        return null;
      })
      .finally(() => {
        pendingAuthPromise = null;
      });
  }
  return pendingAuthPromise;
}

export async function sha256Hex(value: string): Promise<string> {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(trimmed);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash nếu môi trường không có Web Crypto
  let h1 = 0xdeadbeef ^ trimmed.length;
  let h2 = 0x41c6ce57 ^ trimmed.length;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`.slice(0, 64);
}
