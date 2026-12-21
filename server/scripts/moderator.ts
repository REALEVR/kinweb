/**
 * Grant or revoke the moderator role. Deliberately not an API: becoming a
 * moderator should need access to the server, not a click.
 *
 *   npm run moderator -w server -- list
 *   npm run moderator -w server -- grant someone@example.com
 *   npm run moderator -w server -- revoke someone@example.com
 */
import { prisma } from "../src/lib/prisma";

async function main() {
  const [command, email] = process.argv.slice(2);
  if (command === "list") {
    const mods = await prisma.user.findMany({ where: { role: "MODERATOR" }, select: { email: true, displayName: true } });
    console.log(mods.length ? mods.map((m) => `${m.email} (${m.displayName})`).join("\n") : "No moderators.");
    return;
  }
  if ((command !== "grant" && command !== "revoke") || !email) {
    console.error("Usage: moderator list | grant <email> | revoke <email>");
    process.exitCode = 1;
    return;
  }
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    console.error(`No account with the email ${email}. They need to sign up first.`);
    process.exitCode = 1;
    return;
  }
  await prisma.user.update({ where: { id: user.id }, data: { role: command === "grant" ? "MODERATOR" : "USER" } });
  console.log(command === "grant" ? `${email} is now a moderator.` : `${email} is no longer a moderator.`);
}

main().finally(() => prisma.$disconnect());
