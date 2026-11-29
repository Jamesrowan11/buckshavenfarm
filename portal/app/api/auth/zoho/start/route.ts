import { NextResponse } from "next/server";
import { signInUrl, zohoConfigured } from "@/lib/zoho";
import { go, newState } from "@/lib/oauthState";

export const dynamic = "force-dynamic";

/** "Sign in with Zoho" on the login page. */
export async function GET() {
  if (!zohoConfigured()) return go("/login");
  return NextResponse.redirect(signInUrl(await newState("bhf_zoho_signin")), 303);
}
