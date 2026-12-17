import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
  useCallback,
  useRef,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pb, type UserRecord } from "./pocketbase";
import { getPBUpstream } from "./pocketbase-config";
import { clearGuestSession, logGuestLogin } from "./guest-tracking";

const USER_LAST_LOG_KEY = "user_last_log_date_v2";

/**
 * Ghi log user daily active vào login_history (chỉ 1 lần mỗi ngày)
 */
async function logDailyActiveUser(token: string, userId: string) {
  try {
    const now = new Date();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now); // "2026-09-23"

    // Kiểm tra đã log hôm nay chưa
    const lastLogDate = localStorage.getItem(`${USER_LAST_LOG_KEY}:${userId}`);
    if (lastLogDate === today) {
      console.debug('[auth] User already logged today, skip');
      return; // Đã log rồi, không log nữa
    }

    // Ghi log vào login_history
    const response = await fetch(`${getPBUpstream()}/api/collections/login_history/records`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "ngrok-skip-browser-warning": "true",
      },
      body: JSON.stringify({
        user_id: userId,
        login_type: "user",
        login_at: now.toISOString(),
      }),
    });

    if (!response.ok) throw new Error(`Không ghi được lượt truy cập: ${response.status}`);

    // Lưu ngày đã log
    localStorage.setItem(`${USER_LAST_LOG_KEY}:${userId}`, today);
    console.debug('[auth] User logged successfully for', today);
  } catch (error) {
    console.debug("Failed to log daily active user:", error);
  }
}

interface AuthCtx {
  user: UserRecord | null;
  loading: boolean;
  isAdmin: boolean;
  isGuest: boolean;
  login: (identity: string, password: string) => Promise<UserRecord>;
  loginAsGuest: () => void;
  logout: () => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);
const AUTH_REFRESH_TIMEOUT_MS = 3500;
const PASSWORD_REAUTH_INTERVAL_MS = 96 * 60 * 60 * 1000;
const PASSWORD_REAUTH_STORAGE_PREFIX = "jobconnect:password-verified-at:";
export const PASSWORD_REAUTH_NOTICE_KEY = "jobconnect:password-reauth-notice";
export const PASSWORD_REAUTH_NOTICE =
  "Phiên đăng nhập đã hết hạn. Vui lòng nhập lại mật khẩu để tiếp tục.";
let pendingAuthRefresh: Promise<unknown> | null = null;

function passwordReauthStorageKey(userId: string) {
  return `${PASSWORD_REAUTH_STORAGE_PREFIX}${userId}`;
}

function getPasswordVerifiedAt(userId: string): number | undefined | null {
  if (typeof window === "undefined") return undefined;

  const value = window.localStorage.getItem(passwordReauthStorageKey(userId));
  if (value === null) return undefined;

  const verifiedAt = Number(value);
  if (!Number.isFinite(verifiedAt) || verifiedAt <= 0 || verifiedAt > Date.now()) return null;
  return verifiedAt;
}

function savePasswordVerifiedAt(userId: string, verifiedAt = Date.now()) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(passwordReauthStorageKey(userId), String(verifiedAt));
}

function clearPasswordVerifiedAt(userId?: string) {
  if (typeof window === "undefined" || !userId) return;
  window.localStorage.removeItem(passwordReauthStorageKey(userId));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Auth refresh timeout")), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function refreshAuthOnce() {
  if (!pendingAuthRefresh) {
    pendingAuthRefresh = withTimeout(
      pb.collection("users").authRefresh(),
      AUTH_REFRESH_TIMEOUT_MS,
    ).finally(() => {
      pendingAuthRefresh = null;
    });
  }
  return pendingAuthRefresh;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<UserRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [guestModeActive, setGuestModeActive] = useState(false);
  const isRedirectingForPasswordReauth = useRef(false);

  const loginAsGuest = useCallback(() => {
    // Đánh dấu là guest mode trong localStorage
    if (typeof window !== "undefined") {
      window.localStorage.setItem("jobconnect:guest-mode", "true");
    }
    // Không set pb.authStore, giữ user = null
    setUser(null);
    setLoading(false);
    setGuestModeActive(true);

    // Ghi log guest login vào login_history
    logGuestLogin().catch(() => {});
  }, []);

  const logout = useCallback(() => {
    const userId = (pb.authStore.record as UserRecord | null)?.id;
    clearPasswordVerifiedAt(userId);
    pb.authStore.clear();
    // Xóa guest mode flag
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("jobconnect:guest-mode");
    }
    setGuestModeActive(false);
  }, []);

  const expirePasswordReauth = useCallback(
    (userId: string) => {
      if (isRedirectingForPasswordReauth.current || typeof window === "undefined") return;
      isRedirectingForPasswordReauth.current = true;
      clearPasswordVerifiedAt(userId);
      window.sessionStorage.setItem(PASSWORD_REAUTH_NOTICE_KEY, PASSWORD_REAUTH_NOTICE);
      logout();
      window.location.replace("/login");
    },
    [logout],
  );

  useEffect(() => {
    const unsub = pb.authStore.onChange(() => {
      setUser((pb.authStore.record as UserRecord | null) ?? null);
    }, false);
    // Validate the stored session before exposing authenticated UI.
    (async () => {
      try {
        if (pb.authStore.isValid) {
          const storedUser = pb.authStore.record as UserRecord | null;
          const passwordVerifiedAt = storedUser?.id ? getPasswordVerifiedAt(storedUser.id) : null;

          if (!storedUser?.id || passwordVerifiedAt === null) {
            if (storedUser?.id) expirePasswordReauth(storedUser.id);
            else pb.authStore.clear();
            setUser(null);
            return;
          }

          // Existing sessions receive their first 96-hour cycle after this feature is deployed.
          if (passwordVerifiedAt === undefined) savePasswordVerifiedAt(storedUser.id);

          await refreshAuthOnce();
          const refreshedUser = pb.authStore.record as UserRecord | null;
          if (refreshedUser?.status === "disabled") {
            pb.authStore.clear();
            setUser(null);
          } else {
            setUser(refreshedUser ?? null);


          }
        } else {
          setUser(null);
        }
      } catch (error) {
        console.warn("[auth] refresh skipped", error);
        pb.authStore.clear();
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
    return () => unsub();
  }, [expirePasswordReauth]);

  useEffect(() => {
    if (loading || !user?.id || typeof window === "undefined") return;

    const passwordVerifiedAt = getPasswordVerifiedAt(user.id);
    if (passwordVerifiedAt === null) {
      expirePasswordReauth(user.id);
      return;
    }

    const verifiedAt = passwordVerifiedAt ?? Date.now();
    if (passwordVerifiedAt === undefined) savePasswordVerifiedAt(user.id, verifiedAt);

    const enforcePasswordReauth = () => {
      if (Date.now() - verifiedAt >= PASSWORD_REAUTH_INTERVAL_MS) {
        expirePasswordReauth(user.id);
      }
    };

    enforcePasswordReauth();
    const timeoutId = window.setTimeout(
      enforcePasswordReauth,
      Math.max(0, verifiedAt + PASSWORD_REAUTH_INTERVAL_MS - Date.now()),
    );
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") enforcePasswordReauth();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", enforcePasswordReauth);
    return () => {
      window.clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", enforcePasswordReauth);
    };
  }, [expirePasswordReauth, loading, user?.id]);

  // Ghi nhận truy cập ở mọi trang, kể cả phiên đăng nhập được giữ lại.
  useEffect(() => {
    if (loading) return;
    let pending = false;
    const trackVisit = async () => {
      if (document.visibilityState !== "visible" || pending) return;
      pending = true;
      try {
        if (pb.authStore.isValid && user?.id) {
          await logDailyActiveUser(pb.authStore.token, user.id);
        } else if (!user) {
          await logGuestLogin();
        }
      } finally {
        pending = false;
      }
    };
    void trackVisit();
    document.addEventListener("visibilitychange", trackVisit);
    window.addEventListener("online", trackVisit);
    const interval = window.setInterval(trackVisit, 60000);
    return () => {
      document.removeEventListener("visibilitychange", trackVisit);
      window.removeEventListener("online", trackVisit);
      window.clearInterval(interval);
    };
  }, [loading, user?.id]);

  const login = useCallback(async (identity: string, password: string) => {
    const res = await fetch("/api/public/pocketbase-auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity, password }),
    });
    const payload = await res.json().catch(() => ({}));

    if (!res.ok) {
      const error = new Error(payload?.message || "Đăng nhập thất bại") as Error & {
        status?: number;
        data?: unknown;
      };
      error.status = res.status;
      error.data = payload?.data;
      throw error;
    }

    if (payload?.token && payload?.record) {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem("jobconnect:guest-mode");
      }
      pb.authStore.save(payload.token, payload.record);
      savePasswordVerifiedAt(payload.record.id);
      clearGuestSession(); // Xóa guest session khi đăng nhập thành công
    }

    return payload.record as UserRecord;
  }, []);

  const refresh = useCallback(async () => {
    if (pb.authStore.isValid) {
      await refreshAuthOnce();
      setUser((pb.authStore.record as UserRecord | null) ?? null);
    }
  }, []);

  const isGuest =
    typeof window !== "undefined" &&
    window.localStorage.getItem("jobconnect:guest-mode") === "true" &&
    !user;

  return (
    <Ctx.Provider
      value={{
        user,
        loading,
        isAdmin: user?.role === "admin",
        isGuest,
        login,
        loginAsGuest,
        logout,
        refresh,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
