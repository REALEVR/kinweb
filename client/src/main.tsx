import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AuthProvider } from "./lib/auth";
import { ClaimPage } from "./pages/ClaimPage";
import { ModerationPage } from "./pages/ModerationPage";
import { EmergencyReturnPage } from "./pages/EmergencyReturnPage";
import { HomePage } from "./pages/HomePage";
import { MePage } from "./pages/MePage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { PersonPage } from "./pages/PersonPage";
import { RemovePage } from "./pages/RemovePage";
import { SignInPage } from "./pages/SignInPage";
import "./styles.css";

// The demo is served as a single page with no server behind it, so it keeps
// its routes in memory rather than in the address bar.
const Router = import.meta.env.VITE_DEMO ? MemoryRouter : BrowserRouter;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthProvider>
      <Router>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/signin" element={<SignInPage />} />
            <Route path="/me" element={<MePage />} />
            <Route path="/p/:id" element={<PersonPage />} />
            <Route path="/claim/:token" element={<ClaimPage />} />
            <Route path="/emergency/return" element={<EmergencyReturnPage />} />
            <Route path="/moderation" element={<ModerationPage />} />
            <Route path="/remove" element={<RemovePage />} />
            <Route path="/remove/:id" element={<RemovePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Router>
    </AuthProvider>
  </React.StrictMode>
);
