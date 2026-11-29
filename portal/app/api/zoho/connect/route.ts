import { getSession } from "@/lib/auth";
import { connectUrl, zohoConfigured } from "@/lib/zoho";
import { go, newState } from "@/lib/oauthState";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Admin -> Integrations -> Connect Zoho: off to Zoho's consent screen. */
export async function GET() {
  const s = await getSession();
  if (!s || s.role !== "ADMIN") return go("/login");
  if (!zohoConfigured()) return go("/admin/integrations?error=keys");
  return NextResponse.redirect(connectUrl(await newState("bhf_zoho_connect")), 303);
}
