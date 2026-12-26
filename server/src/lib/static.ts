import { existsSync } from "node:fs";
import path from "node:path";
import express, { type Express } from "express";

/**
 * Serves the built client from the API when it is there, so one service can host
 * the whole app. In development Vite serves the client and this does nothing.
 */
export function serveClient(app: Express) {
  const dist = process.env.CLIENT_DIST ?? path.resolve(__dirname, "../../../client/dist");
  const index = path.join(dist, "index.html");
  if (!existsSync(index)) return false;

  app.use("/assets", express.static(path.join(dist, "assets"), { immutable: true, maxAge: "1y" }));
  app.use(express.static(dist, { index: false }));
  // Everything that isn't the API or a built file is a client route such as /p/:id.
  app.get(/^\/(?!(api|assets)(\/|$)).*/, (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(index);
  });
  return true;
}
