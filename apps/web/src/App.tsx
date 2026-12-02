import { BrowserRouter, Route, Routes } from "react-router-dom";

import { AppShell } from "./layout/AppShell.js";
import { AgentsPage } from "./pages/AgentsPage.js";
import { InfrastructurePage } from "./pages/InfrastructurePage.js";
import { InvestigationsPage } from "./pages/InvestigationsPage.js";
import { OverviewPage } from "./pages/OverviewPage.js";
import { SettingsPage } from "./pages/SettingsPage.js";
import { ToolsPage } from "./pages/ToolsPage.js";
import { AppState } from "./state/app-state.js";

export function App() {
  return (
    <AppState>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<OverviewPage />} />
            <Route path="investigations" element={<InvestigationsPage />} />
            <Route path="infrastructure" element={<InfrastructurePage />} />
            <Route path="agents" element={<AgentsPage />} />
            <Route path="tools" element={<ToolsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppState>
  );
}
