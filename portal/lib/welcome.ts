/**
 * Welcome email for new boarders, and one-time "set your password" links
 * (also used by "Forgot your password?"). Only a hash of each link is stored.
 */
import crypto from "node:crypto";
import { db } from "./db";
import { sendMail } from "./mail";
import { SITE_URL } from "./zoho";

const FARM_PHONE = "(301) 440-7800";
const FARM_ADDRESS = "12459 Scaggsville Rd #216, Highland, MD 20777";
export const LOGIN_URL = `${SITE_URL}/portal/login`;

const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

/** A new one-time link; returns the full URL. */
export async function createLoginLink(userId: string, purpose: "welcome" | "reset"): Promise<string> {
  const token = crypto.randomBytes(24).toString("base64url");
  const hours = purpose === "welcome" ? 7 * 24 : 2;
  await db.loginLink.create({
    data: { userId, purpose, tokenHash: hash(token), expiresAt: new Date(Date.now() + hours * 3600_000) },
  });
  return `${SITE_URL}/portal/welcome?t=${token}`;
}

/** The account a link belongs to, if the link is valid, unused and not expired. */
export async function findLoginLink(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const link = await db.loginLink.findUnique({ where: { tokenHash: hash(token) }, include: { user: true } });
  if (!link || link.usedAt || link.expiresAt < new Date() || !link.user.active) return null;
  return link;
}

/** Use a link: it and every other open link for that person stop working. */
export async function useLoginLinks(userId: string) {
  await db.loginLink.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
}

/**
 * Email a boarder their welcome: what's on file, how to sign in, what the portal does.
 * Returns how it was delivered ("logged" = email isn't set up on the server; it's in the app log).
 */
export async function sendBoarderWelcome(userId: string): Promise<"zeptomail" | "sendmail" | "logged"> {
  const u = await db.user.findUnique({
    where: { id: userId },
    include: { horses: { include: { horse: true } }, emergencyContacts: { orderBy: { priority: "asc" } } },
  });
  if (!u) throw new Error("No such account.");
  const link = await createLoginLink(u.id, "welcome");
  const first = u.name.trim().split(/\s+/)[0] || u.name;
  const horses = u.horses.map((h) => h.horse.name);
  const contacts = u.emergencyContacts.map((c) => `${c.name}${c.relation ? ` (${c.relation})` : ""}, ${c.phone}`);

  const text = [
    `Hi ${first},`,
    "",
    "Welcome to Bucks Haven Farm! We've set up your account on our boarder portal, where you can see",
    "everything the barn has on file for you and your horse" + (horses.length > 1 ? "s" : "") + ".",
    "",
    "1. SET YOUR PASSWORD",
    "Click this link to choose your password (it works once, for 7 days):",
    link,
    "",
    "After that, sign in any time at:",
    LOGIN_URL,
    `Your sign-in email: ${u.email}`,
    "Tip: on your phone, open that page and choose \"Add to Home Screen\" so the portal is one tap away.",
    "",
    "2. WHAT WE HAVE ON FILE FOR YOU",
    `Name:            ${u.name}`,
    `Email:           ${u.email}`,
    `Phone:           ${u.phone || "(none yet)"}`,
    `Billing email:   ${u.billingEmail || u.email}`,
    `Horses:          ${horses.length ? horses.join(", ") : "(we'll link your horse to your account shortly)"}`,
    `Emergency contacts: ${contacts.length ? "" : "(none yet)"}`,
    ...contacts.map((c) => `  - ${c}`),
    "If anything is wrong or missing, just reply to this email or call us and we'll fix it.",
    "",
    "3. WHAT YOU CAN DO IN THE PORTAL",
    "- My horses: stall and barn, vet and farrier, feed program and supplements, and documents",
    "  such as Coggins and vaccination records.",
    "- Board invoices: your monthly board invoices and whether each is paid.",
    "- News: announcements from the barn.",
    "- Account: change your password any time.",
    "",
    "4. BILLING",
    `Board is billed monthly and due on the 1st. Invoices are emailed to ${u.billingEmail || u.email}`,
    "from our billing system (Zoho Books) and also show in the portal.",
    "",
    "5. HELP",
    `Forgot your password? Click "Forgot your password?" on the sign-in page.`,
    `Questions? Call us at ${FARM_PHONE} or reply to this email.`,
    "",
    "We're glad to have you with us!",
    "",
    "Bucks Haven Farm",
    FARM_ADDRESS,
    FARM_PHONE,
  ].join("\n");

  const how = await sendMail({
    to: u.email,
    subject: "Welcome to Bucks Haven Farm: set up your boarder portal",
    text,
    replyTo: process.env.TOUR_REQUEST_TO?.trim() || undefined,
  });
  await db.user.update({ where: { id: u.id }, data: { welcomeSentAt: new Date() } });
  return how;
}

/** "Forgot your password?": a 2-hour link by email. Silent if there's no such active account. */
export async function sendPasswordReset(email: string) {
  const u = await db.user.findUnique({ where: { email } });
  if (!u || !u.active) return;
  const link = await createLoginLink(u.id, "reset");
  await sendMail({
    to: u.email,
    subject: "Bucks Haven Farm portal: set a new password",
    text: `Hi ${u.name.split(/\s+/)[0]},\n\nClick this link to choose a new password for the Bucks Haven Farm portal (it works once, for 2 hours):\n${link}\n\n` +
      `If you didn't ask for this, you can ignore this email; your password stays the same.\n\nBucks Haven Farm\n${FARM_PHONE}\n`,
  });
}
