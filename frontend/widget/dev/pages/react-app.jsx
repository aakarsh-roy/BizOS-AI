import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

function Chat() {
  useEffect(() => {
    const s = document.createElement("script");
    s.src = "/widget.js";
    s.async = true;
    s.dataset.bot = "demo";
    s.dataset.api = "http://localhost:4101/api";
    document.head.append(s);
    return () => {
      s.remove();
      window.BizChat?.destroy();
    };
  }, []);
  return null;
}

function App() {
  const [page, setPage] = useState("home");
  const [chat, setChat] = useState(true);
  const go = (next) => {
    history.pushState({}, "", `?page=${next}`);
    setPage(next);
  };
  return (
    <main>
      <h1>React app: {page}</h1>
      <button onClick={() => go(page === "home" ? "shop" : "home")}>Navigate</button>{" "}
      <button onClick={() => setChat(!chat)}>{chat ? "Remove chat" : "Add chat"}</button>{" "}
      {/* What some routers do: replace the whole body. */}
      <button onClick={() => document.body.replaceWith(document.body.cloneNode(false))}>Replace body</button>
      {chat && <Chat />}
    </main>
  );
}

createRoot(document.getElementById("app")).render(<StrictMode><App /></StrictMode>);
