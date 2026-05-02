import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { TrayPopover } from "./pages/TrayPopover";
import { ToastProvider } from "./components/Toast";

const isTray = window.location.hash === "#tray";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ToastProvider>
      {isTray ? <TrayPopover /> : <App />}
    </ToastProvider>
  </React.StrictMode>,
);
