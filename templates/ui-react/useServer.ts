import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentId, ClientMessage, ModelOption, ServerMessage } from "../runtime/src/types";

type State = Extract<ServerMessage, { type: "state" }>;
export type Send = (message: ClientMessage) => void;

/** 서버가 앱 상태와 대화의 단일 원본이다. 화면은 받은 상태를 그린다. */
export function useServer() {
  const [state, setState] = useState<State | null>(null);
  const [models, setModels] = useState<Partial<Record<AgentId, ModelOption[]>>>({});
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    let closed = false;
    let retry = 0;
    const connect = () => {
      const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/ws`);
      socket.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        if (closed) return;
        // 원격에서 세션이 만료되었으면 로그인 화면으로 보낸다.
        void fetch("/session")
          .then((response) => {
            if (response.status === 401) location.assign("/login");
          })
          .catch(() => {
            // 서버가 아직 내려가 있다. 다시 연결을 시도한다.
          });
        retry = window.setTimeout(connect, 1000);
      };
      ws.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as ServerMessage;
        if (message.type === "state") setState(message);
        else if (message.type === "models") setModels((m) => ({ ...m, [message.agent]: message.models }));
        else setError(message.text);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      socket.current?.close();
    };
  }, []);

  const send = useCallback((message: ClientMessage) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message));
  }, []);

  return { state, models, error, setError, connected, send };
}
