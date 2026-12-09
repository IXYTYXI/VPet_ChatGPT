import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { isTauriRuntime } from "./vpet/frameCache";
import "./styles.css";

if (!isTauriRuntime() && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
