import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { AuthProvider, AuthProviders, LoginEvents, LoginRun } from "../accounts";
import { LOCKDOWN } from "./codex";
import { RpcProcess, findBinary, subscriptionEnv } from "./common";

const exec = promisify(execFile);
const EXEC_TIMEOUT_MS = 60_000;

/** 브라우저를 열고 필요하면 코드를 표준 입력으로 받는 CLI 로그인 */
function cliLogin(command: string, args: string[], cwd: string, events: LoginEvents): LoginRun {
  const child = spawn(command, args, { cwd, env: subscriptionEnv(), stdio: ["pipe", "pipe", "pipe"] });
  let output = "";
  let url = false;
  let code = false;
  const read = (data: Buffer) => {
    output = (output + data.toString()).slice(-8000);
    // 터미널 제어 문자나 공백이 뒤따라야 주소를 끝까지 받은 것이다.
    const found = url ? null : /https:\/\/\S+?(?=\s|\p{Cc})/u.exec(output);
    if (found) {
      url = true;
      events.url(found[0]);
    }
    if (!code && /paste/i.test(output)) {
      code = true;
      events.needsCode();
    }
  };
  child.stdout.on("data", read);
  child.stderr.on("data", read);
  child.stdin.on("error", () => {
    // 종료된 프로세스에 코드를 쓴 경우다. exit 처리에서 알린다.
  });
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    // 출력에는 로그인 주소가 섞여 있어 오류에 싣지 않는다.
    child.on("exit", (status) => {
      if (status === 0) resolve();
      else reject(new Error("로그인을 마치지 못했습니다. 코드를 확인하고 다시 시도하세요."));
    });
  });
  return { done, submit: (value) => void child.stdin.write(`${value}\n`), cancel: () => void child.kill() };
}

const claudeStatus = z.object({
  loggedIn: z.boolean(),
  authMethod: z.string(),
  email: z.string().nullish(),
  subscriptionType: z.string().nullish(),
});

function claudeAuth(cwd: string): AuthProvider {
  return {
    async status() {
      // 로그인되어 있지 않으면 종료 코드가 1이지만 JSON은 출력한다.
      const output = await exec(findBinary("claude"), ["auth", "status", "--json"], { cwd, env: subscriptionEnv(), timeout: EXEC_TIMEOUT_MS }).then(
        ({ stdout }) => stdout,
        (error: unknown) => {
          const { stdout } = error as { stdout?: string };
          if (stdout) return stdout;
          throw error;
        },
      );
      const status = claudeStatus.parse(JSON.parse(output));
      if (status.loggedIn && status.authMethod !== "claude.ai") {
        return { signedIn: false, label: null, plan: null, note: "구독이 아닌 방식으로 로그인되어 있습니다." };
      }
      return { signedIn: status.loggedIn, label: status.email ?? null, plan: status.subscriptionType ?? null };
    },
    login: (events) => Promise.resolve(cliLogin(findBinary("claude"), ["auth", "login", "--claudeai"], cwd, events)),
    async logout() {
      await exec(findBinary("claude"), ["auth", "logout"], { cwd, env: subscriptionEnv(), timeout: EXEC_TIMEOUT_MS });
    },
  };
}

const codexAccount = z.object({
  account: z.object({ type: z.string(), email: z.string().nullish(), planType: z.string().nullish() }).nullish(),
});
const codexLogin = z.object({ authUrl: z.url(), loginId: z.string() });
const codexCompleted = z.object({ success: z.boolean(), error: z.string().nullish() });

/** 사용자의 기본 브라우저를 연다. 실패해도 화면의 링크로 열 수 있다. */
function openBrowser(url: string) {
  const command = process.platform === "darwin" ? "open" : "xdg-open";
  spawn(command, [url], { env: subscriptionEnv(), stdio: "ignore" }).on("error", () => {
    // 여는 명령이 없는 환경이다.
  });
}

function codexAuth(cwd: string): AuthProvider {
  async function server() {
    const rpc = new RpcProcess(findBinary("codex"), ["app-server", ...LOCKDOWN.flatMap((c) => ["-c", c])], cwd, subscriptionEnv());
    try {
      await rpc.request("initialize", { clientInfo: { name: "agent-chat", version: "0.1.0" }, capabilities: { experimentalApi: true } });
      rpc.notify("initialized");
      return rpc;
    } catch (error) {
      rpc.kill();
      throw error;
    }
  }
  return {
    async status() {
      const rpc = await server();
      try {
        const { account } = codexAccount.parse(await rpc.request("account/read", { refreshToken: false }));
        if (account && account.type !== "chatgpt") {
          return { signedIn: false, label: null, plan: null, note: "구독이 아닌 방식으로 로그인되어 있습니다." };
        }
        return { signedIn: !!account, label: account?.email ?? null, plan: account?.planType ?? null };
      } finally {
        rpc.kill();
      }
    },
    async login(events) {
      // 로그인 결과를 받는 로컬 콜백 서버가 이 프로세스 안에 있어 끝날 때까지 살려 둔다.
      const rpc = await server();
      let cancel = () => rpc.kill();
      const done = new Promise<void>((resolve, reject) => {
        rpc.onExit = (error) => reject(error);
        rpc.onNotification = (method, params) => {
          if (method !== "account/login/completed") return;
          const { success, error } = codexCompleted.parse(params);
          if (success) resolve();
          // 로그인 콜백 포트가 하나라서, 다른 곳에서 로그인을 시작하면 기다리던 쪽이 취소된다.
          else if (error?.includes("Login cancelled")) reject(new Error("다른 로그인 시도가 시작되어 취소됐습니다. 다시 로그인하세요."));
          else reject(new Error(error ?? "로그인을 마치지 못했습니다."));
        };
        cancel = () => {
          reject(new Error("취소했습니다."));
          rpc.kill();
        };
      }).finally(() => rpc.kill());
      try {
        const { authUrl } = codexLogin.parse(await rpc.request("account/login/start", { type: "chatgpt" }));
        events.url(authUrl);
        openBrowser(authUrl);
      } catch (error) {
        cancel();
        await done.catch(() => {
          // 시작에 실패한 이유를 아래에서 알린다.
        });
        throw error;
      }
      return { done, cancel: () => cancel() };
    },
    async logout() {
      const rpc = await server();
      try {
        await rpc.request("account/logout", {});
      } finally {
        rpc.kill();
      }
    },
  };
}

function agyAuth(cwd: string): AuthProvider {
  return {
    async status() {
      // agy에는 상태 명령이 없어, 세션을 열 수 있는지로 판단한다.
      const rpc = new RpcProcess(findBinary("agy"), ["acp"], cwd, subscriptionEnv());
      const timer = setTimeout(() => rpc.kill(), EXEC_TIMEOUT_MS);
      try {
        await rpc.request("initialize", {
          protocolVersion: 1,
          clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        });
        await rpc.request("session/new", { cwd, mcpServers: [] });
        return { signedIn: true, label: null, plan: null };
      } catch (error) {
        if (/auth/i.test((error as Error).message)) return { signedIn: false, label: null, plan: null };
        throw error;
      } finally {
        clearTimeout(timer);
        rpc.kill();
      }
    },
    login: (events) => Promise.resolve(cliLogin(findBinary("agy"), ["acp", "--login"], cwd, events)),
    async logout() {
      await exec(findBinary("agy"), ["logout"], { cwd, env: subscriptionEnv(), timeout: EXEC_TIMEOUT_MS });
    },
  };
}

export const authProviders = (cwd: string): AuthProviders => ({ claude: claudeAuth(cwd), codex: codexAuth(cwd), agy: agyAuth(cwd) });
