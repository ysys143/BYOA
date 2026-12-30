import { useEffect, useState } from "react";
import { AGENTS, type Account, type AgentId } from "../runtime/src/types";

export type Accounts = Partial<Record<AgentId, Account>>;

const KEY = "agentChat.session";
/** 저장하는 것은 화면에 보여 줄 로그인 상태뿐이다. 토큰은 서버도 받지 않는다. */
interface Saved {
  status: "signedIn" | "signedOut";
  label: string | null;
  plan: string | null;
  checkedAt: string;
}

function load(): Accounts {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Record<AgentId, Saved>>;
    return Object.fromEntries(
      AGENTS.flatMap((agent) => {
        const s = saved[agent];
        return s ? [[agent, { status: s.status, label: s.label, plan: s.plan, url: null, needsCode: false, error: null }]] : [];
      }),
    );
  } catch {
    return {};
  }
}

/** 서버가 확인하기 전에는 지난번 로그인 상태를 보여 준다. */
export function useAccounts(live: Accounts): Accounts {
  const [cached] = useState(load);
  useEffect(() => {
    const before = load();
    const next: Partial<Record<AgentId, Saved>> = {};
    for (const agent of AGENTS) {
      const fresh = live[agent];
      const account = fresh?.status === "signedIn" || fresh?.status === "signedOut" ? fresh : before[agent];
      if (account?.status === "signedIn" || account?.status === "signedOut") {
        next[agent] = { status: account.status, label: account.label, plan: account.plan, checkedAt: new Date().toISOString() };
      }
    }
    localStorage.setItem(KEY, JSON.stringify(next));
  }, [live]);
  const merged: Accounts = { ...cached };
  for (const agent of AGENTS) {
    const fresh = live[agent];
    if (fresh && !(fresh.status === "checking" && merged[agent])) merged[agent] = fresh;
  }
  return merged;
}
