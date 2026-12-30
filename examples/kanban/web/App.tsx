import { useCallback, useEffect, useState } from "react";
import { ChatPanel } from "../agent/ui-react/ChatPanel";
import { useServer } from "../agent/ui-react/useServer";
import type { BoardAction, BoardState, Theme } from "../shared/types";
import { BoardView } from "./Board";
import { Change } from "./Change";

const SUGGESTIONS = ["이것들을 완료로 옮겨 줘", "지난 마감만 보여 줘", "완료 열을 비워 줘"];

function useTheme(theme: Theme) {
  useEffect(() => {
    const system = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = theme === "system" ? (system.matches ? "dark" : "light") : theme;
      const background = getComputedStyle(document.documentElement).getPropertyValue("--bg-canvas");
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", background.trim());
    };
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [theme]);
}

export function App() {
  const { state, models, error, setError, connected, send } = useServer();
  const [chatOpen, setChatOpen] = useState(true);
  const board = state?.app as BoardState | undefined;
  useTheme(board?.ui.theme ?? "system");
  const act = useCallback((action: BoardAction) => send({ type: "app", action }), [send]);
  const undo = useCallback(() => send({ type: "undo", opId: null }), [send]);

  if (!state || !board) return <p className="loading">서버에 연결하는 중…</p>;
  return (
    <div className="app">
      <BoardView board={board} chat={state.chat} act={act} undo={undo} chatOpen={chatOpen} onToggleChat={() => setChatOpen((o) => !o)} />
      {chatOpen && (
        <ChatPanel
          agents={state.agents}
          remote={state.remote}
          accounts={state.accounts}
          access={state.access}
          selected={board.ui.selected.flatMap((id) => board.cards.filter((c) => c.id === id))}
          onDeselect={(ids) => act({ type: "ui", patch: { selected: board.ui.selected.filter((id) => !ids.includes(id)) } })}
          suggestions={SUGGESTIONS}
          chat={state.chat}
          running={state.running}
          models={models}
          send={send}
          renderChange={(change) => <Change change={change} />}
        />
      )}
      {(error !== null || !connected) && (
        <div className="toast" role="alert">
          <span>{connected ? error : "서버 연결이 끊겼습니다. 다시 연결하는 중…"}</span>
          {connected && <button onClick={() => setError(null)}>닫기</button>}
        </div>
      )}
    </div>
  );
}
