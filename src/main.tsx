import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import "./index.css";
import { Admin } from "./app/Admin";
import { Home } from "./app/Home";
import { Settings } from "./app/Settings";
import { Shell } from "./app/Shell";
import { modules } from "./modules";
import { startOutboxSync } from "./core/outbox";
import { startSync } from "./app/startSync";
import { rollForward } from "./modules/reminders/repo";

// Send any queued reminder changes, now and whenever the phone reconnects or the app
// is reopened; and show repeating reminders at their NEXT time.
void rollForward();
startOutboxSync();
startSync();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void rollForward();
});

// Ask the browser to treat our data as important (not clearable when storage is
// low). It may say no; the Settings screen shows the result and lets people retry.
void navigator.storage?.persist?.();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Home />} />
          {modules.map(({ id, path, Page, routes = [] }) => [
            <Route key={id} path={path} element={<Page />} />,
            ...routes.map((r) => <Route key={r.path} path={r.path} element={<r.Element />} />),
          ])}
          <Route path="/settings" element={<Settings />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Home />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
