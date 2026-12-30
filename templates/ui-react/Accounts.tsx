import { Circle, CircleAlert, CircleCheck, ExternalLink, LoaderCircle, SquareTerminal } from "lucide-react";
import { useEffect, useState } from "react";
import { AGENTS, AGENT_TITLES, type Account, type AccountAccess, type AgentId } from "../runtime/src/types";
import type { Send } from "./useServer";
import type { Accounts } from "./useAccounts";

interface Props {
  agents: AgentId[];
  accounts: Accounts;
  access: AccountAccess;
  send: Send;
}

const STATUS: Record<Account["status"], { text: string; icon: typeof Circle }> = {
  checking: { text: "확인 중…", icon: LoaderCircle },
  signedOut: { text: "로그인 필요", icon: Circle },
  signedIn: { text: "로그인됨", icon: CircleCheck },
  signingIn: { text: "로그인 중", icon: LoaderCircle },
  error: { text: "확인 실패", icon: CircleAlert },
};

const SUBSCRIPTION: Record<AgentId, string> = { claude: "Claude 구독 계정", codex: "ChatGPT 구독 계정", agy: "Google 계정" };

export function AccountsPanel({ agents, accounts, access, send }: Props) {
  const connected = agents.join();
  useEffect(() => {
    // 패널을 열 때와 작업자 목록이 바뀔 때 다시 확인한다.
    for (const agent of AGENTS) if (connected.split(",").includes(agent)) send({ type: "account", agent, action: "check" });
  }, [connected, send]);
  const shown = AGENTS.filter((a) => agents.includes(a));
  const signedIn = shown.filter((a) => accounts[a]?.status === "signedIn").length;

  return (
    <div className="accounts">
      <div className="accounts-body">
        <header>
          <h2>구독 계정</h2>
          <span>
            {shown.length}개 중 {signedIn}개 로그인됨
          </span>
        </header>
        <ul>
          {shown.map((agent) => (
            <AccountRow key={agent} agent={agent} account={accounts[agent]} access={access} send={send} />
          ))}
        </ul>
        {access === "view" && <p className="hint-text">원격에서는 상태만 볼 수 있습니다. 로그인은 PC에서 하세요.</p>}
      </div>
      <footer>
        <SquareTerminal size={15} aria-hidden />
        <div>
          <strong>로그인과 토큰 보관은 각 공식 CLI가 처리합니다.</strong>
          <p>터미널에서 쓰는 로그인과 같은 계정입니다.</p>
          <p>이 브라우저에는 계정과 요금제만 저장합니다.</p>
        </div>
      </footer>
    </div>
  );
}

function AccountRow({ agent, account, access, send }: { agent: AgentId; account: Account | undefined; access: AccountAccess; send: Send }) {
  const [confirming, setConfirming] = useState(false);
  const status = account?.status ?? "checking";
  const name = AGENT_TITLES[agent];
  const { text, icon: Icon } = STATUS[status];
  const canSignIn = access !== "view";
  return (
    <li className={status}>
      <header>
        <strong translate="no">
          <i style={{ background: `var(--ac-worker-${agent})` }} />
          {name}
        </strong>
        <span className="state" role="status">
          <Icon size={13} aria-hidden />
          {text}
        </span>
      </header>
      {account?.error && <p className="danger-text">{account.error}</p>}
      {status === "signedIn" && (
        <div className="identity">
          <div>
            {account?.label && <p>{account.label}</p>}
            {account?.plan && (
              <small>
                요금제 <span className="mono">{account.plan}</span>
              </small>
            )}
          </div>
          {access === "full" && !confirming && (
            <button type="button" className="outlined" onClick={() => setConfirming(true)}>
              로그아웃
            </button>
          )}
        </div>
      )}
      {status === "signedIn" && confirming && (
        <div className="confirm">
          <p>터미널의 {name}도 로그아웃됩니다.</p>
          <button type="button" className="outlined" onClick={() => setConfirming(false)}>
            유지
          </button>
          <button
            type="button"
            className="danger-fill"
            onClick={() => {
              setConfirming(false);
              send({ type: "account", agent, action: "logout" });
            }}
          >
            로그아웃
          </button>
        </div>
      )}
      {(status === "signedOut" || status === "error") && canSignIn && (
        <>
          <p className="hint-text">{SUBSCRIPTION[agent]}으로 로그인하세요.</p>
          <button type="button" className="primary wide" onClick={() => send({ type: "account", agent, action: "login" })}>
            {name} 로그인
          </button>
        </>
      )}
      {status === "signingIn" && <SigningIn agent={agent} account={account} canSignIn={canSignIn} send={send} />}
    </li>
  );
}

function SigningIn({ agent, account, canSignIn, send }: { agent: AgentId; account: Account | undefined; canSignIn: boolean; send: Send }) {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const url = account?.url;
  return (
    <>
      <ol>
        <li>
          <p>{url ? "로그인 페이지에서 계정을 확인하세요." : "로그인 주소를 받는 중…"}</p>
          {url && (
            <div className="row">
              <a className="primary" href={url} target="_blank" rel="noreferrer">
                <ExternalLink size={14} aria-hidden />
                로그인 페이지 열기
              </a>
              <button type="button" className="outlined" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}>
                {copied ? "복사함" : "주소 복사"}
              </button>
            </div>
          )}
        </li>
        {account?.needsCode && canSignIn && (
          <li>
            <p>화면에 나온 코드를 붙여 넣으세요.</p>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) send({ type: "account", agent, action: "code", code: code.trim() });
                setCode("");
              }}
            >
              <input
                name="code"
                autoComplete="off"
                spellCheck={false}
                aria-label={`${AGENT_TITLES[agent]} 인증 코드`}
                placeholder="인증 코드…"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <button type="submit" className="primary" disabled={!code.trim()}>
                확인
              </button>
            </form>
          </li>
        )}
      </ol>
      <div className="waiting">
        <span>{account?.needsCode ? "로그인이 끝나기를 기다리고 있습니다." : "승인하면 자동으로 끝납니다."}</span>
        {canSignIn && (
          <button type="button" onClick={() => send({ type: "account", agent, action: "cancel" })}>
            취소
          </button>
        )}
      </div>
    </>
  );
}
