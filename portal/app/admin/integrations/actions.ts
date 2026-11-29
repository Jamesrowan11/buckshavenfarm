"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { chooseBooksOrg, disconnect, syncAllBoarders } from "@/lib/zoho";

export async function pickBooksOrg(formData: FormData) {
  await requireRole("ADMIN");
  await chooseBooksOrg(String(formData.get("org") || ""));
  revalidatePath("/admin/integrations");
  redirect("/admin/integrations?saved=1");
}

export async function syncNow() {
  await requireRole("ADMIN");
  const r = await syncAllBoarders();
  if (r.failed.length) console.error("[zoho] sync problems:\n" + r.failed.join("\n"));
  revalidatePath("/admin/integrations");
  redirect(`/admin/integrations?synced=${r.ok}&failed=${r.failed.length}`);
}

export async function disconnectZoho() {
  await requireRole("ADMIN");
  await disconnect();
  revalidatePath("/admin/integrations");
  redirect("/admin/integrations?disconnected=1");
}
