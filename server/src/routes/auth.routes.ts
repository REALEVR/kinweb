import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { decideGoogleSignIn, verifyGoogleCredential } from "../lib/google";
import { hashPassword, signToken, verifyPassword } from "../lib/auth";

export const authRouter = Router();

const credentials = z.object({
  email: z.email(),
  password: z.string().min(8, "Use at least 8 characters."),
  displayName: z.string().min(1).max(80).optional(),
});

authRouter.post("/register", async (req, res, next) => {
  try {
    const body = credentials.parse(req.body);
    const existing = await prisma.user.findFirst({
      where: { email: { equals: body.email, mode: "insensitive" } },
    });
    if (existing) return res.status(409).json({ error: "That email is already registered." });

    const user = await prisma.user.create({
      data: {
        email: body.email,
        passwordHash: await hashPassword(body.password),
        displayName: body.displayName ?? body.email.split("@")[0],
      },
      select: { id: true, email: true, displayName: true },
    });
    res.status(201).json({ user, token: signToken({ userId: user.id }) });
  } catch (err) { next(err); }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const body = credentials.pick({ email: true, password: true }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    // Same response either way — never reveal whether an email is registered.
    if (!user?.passwordHash || !(await verifyPassword(body.password, user.passwordHash))) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }
    res.json({
      user: publicUser(user),
      token: signToken({ userId: user.id }),
    });
  } catch (err) { next(err); }
});

/** Signs in, or signs up, with the ID token from Google's button. */
authRouter.post("/google", async (req, res, next) => {
  try {
    const { credential } = z.object({ credential: z.string().min(1).max(8192) }).parse(req.body);
    const profile = await verifyGoogleCredential(credential);
    if (!profile) return res.status(401).json({ error: "Google sign-in didn't work. Please try again." });

    const select = { id: true, email: true, displayName: true, role: true } as const;
    const byGoogleId = await prisma.user.findUnique({ where: { googleId: profile.googleId }, select });
    const byEmail = byGoogleId ? null : await prisma.user.findFirst({
      where: { email: { equals: profile.email, mode: "insensitive" } }, select,
    });

    const decision = decideGoogleSignIn(byGoogleId, byEmail);
    if (decision === "USE_PASSWORD") {
      return res.status(409).json({ error: "There's already an account with that email. Sign in with its password instead." });
    }
    const user = byGoogleId ?? await prisma.user.create({
      data: {
        email: profile.email,
        googleId: profile.googleId,
        displayName: (profile.name ?? profile.email.split("@")[0]!).slice(0, 80),
      },
      select,
    });
    res.status(decision === "CREATE" ? 201 : 200).json({ user: publicUser(user), token: signToken({ userId: user.id }) });
  } catch (err) { next(err); }
});

authRouter.get("/me", async (req, res, next) => {
  try {
    if (!req.userId) return res.json({ user: null });
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, email: true, displayName: true, role: true },
    });
    res.json({ user: user && publicUser(user) });
  } catch (err) { next(err); }
});

/**
 * What the client learns about the signed-in account. isModerator only shows
 * or hides the console link; every console route checks the role itself.
 */
function publicUser(u: { id: string; email: string; displayName: string; role: string }) {
  return { id: u.id, email: u.email, displayName: u.displayName, isModerator: u.role === "MODERATOR" };
}
