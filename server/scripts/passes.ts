/**
 * Tree passes, for whoever answers payment questions.
 *
 *   npm run passes -w server -- list
 *   npm run passes -w server -- refunded <reference>   after refunding it in the Flutterwave dashboard; ends the pass
 *   npm run passes -w server -- grant <email>          a free year, for example to test or to put something right
 */
import { randomBytes } from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { passEnds } from "../src/lib/passRules";
import { passUntil } from "../src/lib/treePass";

async function main() {
  const [command, arg] = process.argv.slice(2);
  if (command === "list") {
    const rows = await prisma.treePass.findMany({
      where: { status: { not: "PENDING" } }, include: { user: { select: { email: true } } }, orderBy: { paidAt: "desc" }, take: 200,
    });
    for (const r of rows) {
      console.log(`${r.id}  ${r.status}  ${r.currency} ${(r.amountCents / 100).toFixed(2)}  Flutterwave ${r.providerId ?? "-"}  ${r.user.email}  until ${r.expiresAt?.toISOString().slice(0, 10)}`);
    }
    if (!rows.length) console.log("No passes yet.");
    return;
  }
  if (command === "refunded" && arg) {
    const { count } = await prisma.treePass.updateMany({ where: { id: arg, status: "PAID" }, data: { status: "REFUNDED" } });
    console.log(count ? "Marked as refunded. The pass has ended." : "No paid pass with that reference.");
    if (!count) process.exitCode = 1;
    return;
  }
  if (command === "grant" && arg) {
    const user = await prisma.user.findUnique({ where: { email: arg } });
    if (!user) { console.error("No account with that email."); process.exitCode = 1; return; }
    const now = new Date();
    const expiresAt = passEnds(now, await passUntil(user.id));
    await prisma.treePass.create({
      data: { id: `gift-${randomBytes(12).toString("hex")}`, userId: user.id, amountCents: 0, currency: "USD", status: "PAID", paidAt: now, expiresAt },
    });
    console.log(`Given until ${expiresAt.toISOString().slice(0, 10)}.`);
    return;
  }
  console.error("Usage: passes list | refunded <reference> | grant <email>");
  process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
