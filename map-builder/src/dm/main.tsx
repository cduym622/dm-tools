import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./components/App";
import { boot } from "./actions";
import { startTableLink } from "./tableLink";
import { startPlayerLink } from "./playerLink";
import { getState } from "./store";

startTableLink();
startPlayerLink();
// Lets browser-driven checks read state during development.
if (import.meta.env.DEV) Object.assign(window, { __mapBuilder: { getState } });
void boot();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
