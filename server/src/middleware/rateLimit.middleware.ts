import { createHmac } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../lib/env";
import { prisma } from "../lib/prisma";

/**
 * A small fixed-window rate limiter, keyed by client IP and kept in Postgres.
 *
 * Two routes need it from day one: sign-in (password guessing) and erasure,
 * which deliberately locks a profile immediately and without an account — the
 * right call for the person asking, but without a limit one script could lock
 * the whole graph. The count is shared because several copies of the server can
 * run at once. IPs are stored only as keyed hashes, and only until they expire.
 */
export function rateLimit({ name, windowMs, max, message }: { name: string; windowMs: number; max: number; message: string }) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const key = createHmac("sha256", env.jwtSecret).update(`${name}:${req.ip ?? "unknown"}`).digest("hex");
      // One statement, so simultaneous requests can't slip past the count.
      const [row] = await prisma.$queryRaw<{ count: number; wait: number }[]>`
        INSERT INTO "RateLimit" AS r ("key", "count", "resetAt")
        VALUES (${key}, 1, (now() AT TIME ZONE 'utc') + ${windowMs}::int * interval '1 millisecond')
        ON CONFLICT ("key") DO UPDATE SET
          "count"   = CASE WHEN r."resetAt" <= now() AT TIME ZONE 'utc' THEN 1 ELSE r."count" + 1 END,
          "resetAt" = CASE WHEN r."resetAt" <= now() AT TIME ZONE 'utc' THEN excluded."resetAt" ELSE r."resetAt" END
        RETURNING "count", ceil(extract(epoch FROM "resetAt" - (now() AT TIME ZONE 'utc')))::int AS "wait"`;

      if (Math.random() < 0.02) await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });

      if (row && row.count > max) {
        res.setHeader("Retry-After", Math.max(1, row.wait));
        return res.status(429).json({ error: message });
      }
      next();
    } catch (err) { next(err); }
  };
}
