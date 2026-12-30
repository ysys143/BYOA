import type { AuthProvider } from "../agent/runtime/src/accounts";

/** 코드 "ok"를 받으면 로그인되는 모의 공급자 */
export function fakeProvider() {
  let signedIn = false;
  const provider: AuthProvider = {
    status: () => Promise.resolve({ signedIn, label: signedIn ? "me@example.com" : null, plan: null }),
    login(events) {
      let finish: (error?: Error) => void = () => undefined;
      const done = new Promise<void>((resolve, reject) => {
        finish = (error) => {
          if (error) reject(error);
          else resolve();
        };
      });
      events.url("https://example.com/authorize");
      events.needsCode();
      return Promise.resolve({
        done,
        submit: (code) => {
          signedIn = code === "ok";
          finish(signedIn ? undefined : new Error("잘못된 코드"));
        },
        cancel: () => finish(new Error("종료")),
      });
    },
    logout: () => {
      signedIn = false;
      return Promise.resolve();
    },
  };
  return provider;
}
