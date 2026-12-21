import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AuthProvider } from "./lib/auth";
import { ClaimPage } from "./pages/ClaimPage";
import { ModerationPage } from "./pages/ModerationPage";
import { HomePage } from "./pages/HomePage";
import { MePage } from "./pages/MePage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { PersonPage } from "./pages/PersonPage";
import { RemovePage } from "./pages/RemovePage";
import { SignInPage } from "./pages/SignInPage";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/signin" element={<SignInPage />} />
            <Route path="/me" element={<MePage />} />
            <Route path="/p/:id" element={<PersonPage />} />
            <Route path="/claim/:token" element={<ClaimPage />} />
            <Route path="/moderation" element={<ModerationPage />} />
            <Route path="/remove" element={<RemovePage />} />
            <Route path="/remove/:id" element={<RemovePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </React.StrictMode>
);
