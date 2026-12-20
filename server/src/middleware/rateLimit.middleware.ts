import type { NextFunction, Request, Response } from "express";

/**
 * A small fixed-window rate limiter, in memory, keyed by client IP.
 *
 * Two routes need it from day one: sign-in (password guessing) and erasure,
 * which deliberately locks a profile immediately and without an account — the
 * right call for the person asking, but without a limit one script could lock
 * the whole graph. In-memory is fine for a single API instance; move to a
 * shared store (Redis, or Postgres) before running more than one.
 */
export function rateLimit({ windowMs, max, message }: { windowMs: number; max: number; message: string }) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip ?? "unknown";
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;

    // Keep the map from growing without bound on a long-running process.
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }

    if (entry.count > max) {
      res.setHeader("Retry-After", Math.ceil((entry.resetAt - now) / 1000));
      return res.status(429).json({ error: message });
    }
    next();
  };
}
