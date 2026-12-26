import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./lib/env";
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
import { moderationRouter } from "./routes/moderation.routes";

const app = express();

// Behind Render/Railway/Fly the client IP arrives in X-Forwarded-For; without
// this every request appears to come from the proxy and shares one limit.
app.set("trust proxy", 1);

app.use(helmet());
app.use(cors({ origin: env.clientOrigin, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(withUser);

app.get("/", (_req, res) =>
  res.json({ name: "My Family Tree API", ok: true, docs: "This is the API. The app lives at the client URL; endpoints are under /api." })
);
app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.use(
  ["/api/auth/login", "/api/auth/register"],
  rateLimit({ windowMs: 15 * 60_000, max: 20, message: "Too many attempts. Wait a few minutes and try again." })
);
app.use(
  "/api/erasure",
  rateLimit({ windowMs: 60 * 60_000, max: 10, message: "Too many requests from this connection. Try again in an hour, or contact us." })
);
app.use("/api/auth", authRouter);
app.use("/api/people", peopleRouter);
app.use("/api/erasure", erasureRouter);
app.use("/api", relationshipsRouter);
app.use("/api", claimsRouter);
app.use("/api/merges", mergesRouter);
app.use("/api", emergencyRouter);
app.use("/api/moderation", moderationRouter);

app.use(errorHandler);

app.listen(env.port, () => {
  // eslint-disable-next-line no-console
  console.log(`My Family Tree API on :${env.port}`);
});
