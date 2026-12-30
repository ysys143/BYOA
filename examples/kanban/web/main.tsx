import { createRoot } from "react-dom/client";
import "@fontsource/ibm-plex-sans-kr/400.css";
import "@fontsource/ibm-plex-sans-kr/500.css";
import "@fontsource/ibm-plex-sans-kr/600.css";
import "@fontsource/ibm-plex-sans-kr/700.css";
import "@fontsource/ibm-plex-mono/500.css";
import { App } from "./App";
import "../agent/agent-chat.css";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root가 없습니다.");
createRoot(root).render(<App />);
