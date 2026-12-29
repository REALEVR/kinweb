import express from "express";
import compression from "compression";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./lib/env";
import { serveClient } from "./lib/static";
import { withUser } from "./middleware/auth.middleware";
import { errorHandler } from "./middleware/error.middleware";
import { rateLimit } from "./middleware/rateLimit.middleware";
import { authRouter } from "./routes/auth.routes";
import { peopleRouter } from "./routes/people.routes";
import { erasureRouter } from "./routes/erasure.routes";
import { relationshipsRouter } from "./routes/relationships.routes";
import { claimsRouter } from "./routes/claims.routes";
import { mergesRouter } from "./routes/merges.routes";
import { emergencyRouter } from "./routes/emergency.routes";
import { treePassRouter } from "./routes/treePass.routes";
import { moderationRouter } from "./routes/moderation.routes";

export function createApp() {
  const app = express();

  // Behind a proxy or a Lambda function URL the client IP arrives in X-Forwarded-For; without
  // this every request appears to come from the proxy and shares one limit.
  app.set("trust proxy", 1);

  app.use(compression());
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        // Google's sign-in button: its script, its frame, its calls home, its styles.
        "script-src": ["'self'", "https://accounts.google.com/gsi/client"],
        "frame-src": ["https://accounts.google.com/gsi/"],
        "connect-src": ["'self'", "https://accounts.google.com/gsi/"],
        "style-src": ["'self'", "'unsafe-inline'", "https://accounts.google.com/gsi/style", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com"],
        // Photos are stored as data: URLs; choosing one and "Save as image" use blobs.
        "img-src": ["'self'", "data:", "blob:"],
        "upgrade-insecure-requests": env.isProduction ? [] : null,
      },
    },
    // Google's sign-in window has to report back to this page, and Google checks
    // which site the button is on. Helmet's stricter defaults block both.
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  }));
  app.use(cors({ origin: env.clientOrigin, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(withUser);

  app.get("/api", (_req, res) =>
    res.json({ name: "My Family Tree API", ok: true, docs: "This is the API. The app lives at the client URL; endpoints are under /api." })
  );
  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.get("/api/config", (_req, res) => res.json({ googleClientId: env.googleClientId }));
  app.use(
    ["/api/auth/login", "/api/auth/register", "/api/auth/google"],
    rateLimit({ name: "auth", windowMs: 15 * 60_000, max: 20, message: "Too many attempts. Wait a few minutes and try again." })
  );
  app.use(
    "/api/erasure",
    rateLimit({ name: "erasure", windowMs: 60 * 60_000, max: 10, message: "Too many requests from this connection. Try again in an hour, or contact us." })
  );
  app.use("/api/auth", authRouter);
  app.use("/api/people", peopleRouter);
  app.use("/api/erasure", erasureRouter);
  app.use("/api", relationshipsRouter);
  app.use("/api", claimsRouter);
  app.use("/api/merges", mergesRouter);
  app.use("/api", emergencyRouter);
  app.use("/api", treePassRouter);
  app.use("/api/moderation", moderationRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));

  serveClient(app);

  app.use(errorHandler);

  return app;
}
