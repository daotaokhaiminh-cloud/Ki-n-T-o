import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
] as const;

// In-memory only OAuth access token (never persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

function setCachedAccessToken(token: string | null) {
  cachedAccessToken = token;
  tokenListeners.forEach((listener) => listener(token));
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  setCachedAccessToken(null);
}

export function subscribeAccessToken(
  listener: (token: string | null) => void
): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function initAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      setCachedAccessToken(null);
    }
    callback(user);
  });
}

export async function signInWithGoogle(options?: {
  forceAccountSelect?: boolean;
}): Promise<{ user: User; accessToken: string }> {
  const provider = new GoogleAuthProvider();
  WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));

  if (options?.forceAccountSelect) {
    provider.setCustomParameters({ prompt: 'select_account' });
  }

  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken ?? null;

    if (!accessToken) {
      throw new Error(
        'Không nhận được quyền truy cập Google Sheets/Drive. Vui lòng thử đăng nhập lại.'
      );
    }

    setCachedAccessToken(accessToken);
    return { user: result.user, accessToken };
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'Tên miền chia sẻ này chưa hỗ trợ cửa sổ đăng nhập Google. Vui lòng cập nhật mã Apps Script để đăng nhập Admin trực tiếp bằng mật khẩu không cần Google Popup.'
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Trình duyệt đã chặn cửa sổ đăng nhập Google. Vui lòng cho phép mở cửa sổ bật lên (pop-up) rồi thử lại.'
      );
    }
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.');
    }
    throw err;
  }
}

export async function signOutGoogle(): Promise<void> {
  setCachedAccessToken(null);
  await signOut(auth);
}
