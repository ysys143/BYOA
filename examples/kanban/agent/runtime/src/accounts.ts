import type { Account, AccountAction, AgentId } from "./types";

export interface Identity {
  signedIn: boolean;
  label: string | null;
  plan: string | null;
  note?: string;
}

export interface LoginEvents {
  url: (url: string) => void;
  needsCode: () => void;
}

export interface LoginRun {
  done: Promise<void>;
  submit?: (code: string) => void;
  cancel: () => void;
}

/** 공급자별 로그인. 토큰은 공식 CLI가 보관하며 이 인터페이스를 지나가지 않는다. */
export interface AuthProvider {
  status: () => Promise<Identity>;
  login: (events: LoginEvents) => Promise<LoginRun>;
  logout: () => Promise<void>;
}

export type AuthProviders = Partial<Record<AgentId, AuthProvider>>;

const LOGIN_TIMEOUT_MS = 10 * 60_000;
const EMPTY: Account = { status: "checking", label: null, plan: null, url: null, needsCode: false, error: null };

interface Attempt {
  cancelled: boolean;
  run?: LoginRun;
}

export function accountManager(providers: AuthProviders, onChange: () => void, onSwitch: (agent: AgentId) => void) {
  const accounts: Partial<Record<AgentId, Account>> = {};
  const attempts = new Map<AgentId, Attempt>();

  const set = (agent: AgentId, patch: Partial<Account>) => {
    accounts[agent] = { ...(accounts[agent] ?? EMPTY), ...patch };
    onChange();
  };

  async function refresh(agent: AgentId, provider: AuthProvider) {
    try {
      const { signedIn, label, plan, note } = await provider.status();
      // 확인하는 사이에 로그인을 시작했으면 그 상태를 덮지 않는다.
      if (!attempts.has(agent)) set(agent, { ...EMPTY, status: signedIn ? "signedIn" : "signedOut", label, plan, error: note ?? null });
    } catch (error) {
      if (!attempts.has(agent)) set(agent, { ...EMPTY, status: "error", error: (error as Error).message });
    }
  }

  async function login(agent: AgentId, provider: AuthProvider) {
    if (attempts.has(agent)) return;
    const attempt: Attempt = { cancelled: false };
    attempts.set(agent, attempt);
    set(agent, { ...EMPTY, status: "signingIn" });
    let failure: string | null = null;
    let timer: NodeJS.Timeout | undefined;
    try {
      attempt.run = await provider.login({ url: (url) => set(agent, { url }), needsCode: () => set(agent, { needsCode: true }) });
      // 시작을 기다리는 동안 취소한 경우다.
      if (attempt.cancelled) attempt.run.cancel();
      timer = setTimeout(() => attempt.run?.cancel(), LOGIN_TIMEOUT_MS);
      await attempt.run.done;
    } catch (error) {
      if (!attempt.cancelled) failure = (error as Error).message;
    } finally {
      clearTimeout(timer);
      attempts.delete(agent);
    }
    if (!attempt.cancelled && failure === null) onSwitch(agent);
    await refresh(agent, provider);
    if (failure !== null) set(agent, { error: failure });
  }

  return {
    list: () => accounts,
    async run(agent: AgentId, action: AccountAction, code?: string) {
      const provider = providers[agent];
      if (!provider) return;
      switch (action) {
        case "check":
          if (attempts.has(agent)) return;
          if (!accounts[agent]) set(agent, EMPTY);
          await refresh(agent, provider);
          return;
        case "login":
          await login(agent, provider);
          return;
        case "code":
          if (code) attempts.get(agent)?.run?.submit?.(code.replace(/\s/g, "").slice(0, 2048));
          return;
        case "cancel": {
          const attempt = attempts.get(agent);
          if (!attempt) return;
          attempt.cancelled = true;
          attempt.run?.cancel();
          return;
        }
        case "logout":
          if (attempts.has(agent)) return;
          await provider.logout();
          onSwitch(agent);
          await refresh(agent, provider);
          return;
      }
    },
    dispose() {
      for (const attempt of attempts.values()) {
        attempt.cancelled = true;
        attempt.run?.cancel();
      }
    },
  };
}
