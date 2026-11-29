"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { syncBoarderQuietly } from "@/lib/zoho";
import { cookies } from "next/headers";
import crypto from "node:crypto";
import { createLoginLink, sendBoarderWelcome } from "@/lib/welcome";

function strOrNull(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
}

export async function createBoarder(formData: FormData) {
  await requireRole("ADMIN");
  const email = String(formData.get("email") || "").trim().toLowerCase();
  // Without a temp password the account gets an unguessable one; the boarder
  // chooses their own from the welcome email's link.
  const password = String(formData.get("password") || "") || crypto.randomBytes(24).toString("base64url");
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) redirect(`/admin/boarders/${existing.id}?exists=1`);

  const user = await db.user.create({
    data: {
      name: String(formData.get("name") || "").trim(),
      email,
      phone: strOrNull(formData.get("phone")),
      billingEmail: strOrNull(formData.get("billingEmail")),
      passwordHash: await bcrypt.hash(password, 12),
      role: "BOARDER",
    },
  });
  await syncBoarderQuietly(user.id); // copy to Zoho CRM + Books, if connected
  let welcome = "";
  if (formData.get("sendWelcome") === "on") {
    try {
      welcome = (await sendBoarderWelcome(user.id)) === "logged" ? "logged" : "sent";
    } catch (e) {
      console.error("[welcome] failed:", (e as Error).message);
      welcome = "failed";
    }
  }
  revalidatePath("/admin/boarders");
  redirect(`/admin/boarders/${user.id}${welcome ? `?welcome=${welcome}` : ""}`);
}

export async function updateBoarder(userId: string, formData: FormData) {
  await requireRole("ADMIN");
  await db.user.update({
    where: { id: userId },
    data: {
      name: String(formData.get("name") || "").trim(),
      phone: strOrNull(formData.get("phone")),
      billingEmail: strOrNull(formData.get("billingEmail")),
      active: formData.get("active") === "on",
    },
  });
  await syncBoarderQuietly(userId);
  revalidatePath(`/admin/boarders/${userId}`);
  revalidatePath("/admin/boarders");
}

export async function addEmergencyContact(userId: string, formData: FormData) {
  await requireRole("ADMIN");
  const name = String(formData.get("name") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  if (!name || !phone) return;
  const count = await db.emergencyContact.count({ where: { userId } });
  await db.emergencyContact.create({
    data: {
      userId,
      name,
      phone,
      relation: strOrNull(formData.get("relation")),
      priority: count + 1,
    },
  });
  revalidatePath(`/admin/boarders/${userId}`);
}

export async function deleteEmergencyContact(userId: string, contactId: string) {
  await requireRole("ADMIN");
  await db.emergencyContact.delete({ where: { id: contactId } });
  revalidatePath(`/admin/boarders/${userId}`);
}

export async function resetBoarderPassword(userId: string, formData: FormData) {
  await requireRole("ADMIN");
  const password = String(formData.get("password") || "").trim();
  if (password.length < 8) return;
  await db.user.update({
    where: { id: userId },
    data: { passwordHash: await bcrypt.hash(password, 12) },
  });
  revalidatePath(`/admin/boarders/${userId}`);
}

/** Email the welcome (with a fresh set-password link) again. */
export async function resendWelcome(userId: string) {
  await requireRole("ADMIN");
  let welcome = "sent";
  try {
    welcome = (await sendBoarderWelcome(userId)) === "logged" ? "logged" : "sent";
  } catch (e) {
    console.error("[welcome] failed:", (e as Error).message);
    welcome = "failed";
  }
  revalidatePath(`/admin/boarders/${userId}`);
  redirect(`/admin/boarders/${userId}?welcome=${welcome}`);
}

/** A set-password link to copy and text to the boarder (shown once, for 2 minutes, to this admin). */
export async function makeSetupLink(userId: string) {
  await requireRole("ADMIN");
  const link = await createLoginLink(userId, "welcome");
  (await cookies()).set(`bhf_link_${userId}`, link, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 120, path: "/portal/admin",
  });
  redirect(`/admin/boarders/${userId}?link=1`);
}
