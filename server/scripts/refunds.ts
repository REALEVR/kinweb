/**
 * Payments for an emergency contact that was withdrawn before it could be
 * shown. Refund each one in the Flutterwave dashboard, then mark it here.
 *
 *   npm run refunds -w server -- list
 *   npm run refunds -w server -- done <reference>
 */
import { prisma } from "../src/lib/prisma";

async function main() {
  const [command, ref] = process.argv.slice(2);
  if (command === "list") {
    // Including people who paid and never came back to find it was withdrawn.
    const rows = await prisma.emergencyUnlock.findMany({
      where: { OR: [{ status: "REFUND_DUE" }, { status: "PAID", viewedAt: null, expiresAt: { lt: new Date() } }] },
      include: { buyer: { select: { email: true } } }, orderBy: { paidAt: "asc" },
    });
    for (const r of rows) {
      console.log(`${r.id}  ${r.currency} ${(r.amountCents / 100).toFixed(2)}  Flutterwave ${r.providerId}  ${r.buyer.email}  ${r.status === "PAID" ? "(paid, never viewed: check with them)" : ""}`);
    }
    if (!rows.length) console.log("No refunds due.");
    return;
  }
  if (command === "done" && ref) {
    const { count } = await prisma.emergencyUnlock.updateMany({
      where: { id: ref, OR: [{ status: "REFUND_DUE" }, { status: "PAID", viewedAt: null }] }, data: { status: "REFUNDED" },
    });
    console.log(count ? "Marked as refunded." : "No refund due with that reference.");
    if (!count) process.exitCode = 1;
    return;
  }
  console.error("Usage: refunds list | done <reference>");
  process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
