import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname } from "node:path";

const CLOSE_LIMIT_MS = 5000;

/** 신호를 받거나 부모가 끝나면 작업자 CLI를 정리하고 끝낸다. */
export function closeOnExit(close: () => Promise<void>) {
  let closing = false;
  const stop = () => {
    if (closing) return;
    closing = true;
    // 정리가 멈춰도 프로세스가 남지 않게 한다.
    setTimeout(() => process.exit(1), CLOSE_LIMIT_MS).unref();
    void close().finally(() => process.exit(0));
  };
  // SIGHUP은 터미널 창을 닫을 때 온다.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, stop);
  // 데스크톱 셸이 강제 종료되면 신호가 오지 않는다. 셸이 연 파이프가 닫히는 것으로 안다.
  if (process.env.AGENT_CHAT_EXIT_ON_STDIN_CLOSE) {
    process.stdin.on("end", stop).on("error", stop).resume();
    // 부모가 죽으면 출력도 실패한다. 정리하기 전에 죽지 않게 한다.
    process.stdout.on("error", stop);
    process.stderr.on("error", stop);
  }
}

const free = (port: number) =>
  new Promise<boolean>((done) => {
    const probe = createServer().once("error", () => done(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)));
  });

/** 포트가 바뀌면 화면의 출처가 달라져 localStorage가 사라진다. 지난번 포트가 비어 있으면 다시 쓴다. */
export async function savedPort(file: string): Promise<number> {
  try {
    const port = Number(readFileSync(file, "utf8"));
    return Number.isInteger(port) && port > 1023 && port < 65536 && (await free(port)) ? port : 0;
  } catch {
    return 0; // 첫 실행
  }
}

export function savePort(file: string, port: number) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, String(port));
}
