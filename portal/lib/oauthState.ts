import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SITE_URL } from "./zoho";

/** Random state for an OAuth round trip, remembered in a short-lived cookie. */
export async function newState(name: string): Promise<string> {
  const state = crypto.randomBytes(24).toString("hex");
  (await cookies()).set(name, state, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600, path: "/portal/api",
  });
  return state;
}

/** True if the state Zoho sent back matches the cookie (used once). */
export async function checkState(name: string, got: string | null): Promise<boolean> {
  const jar = await cookies();
  const want = jar.get(name)?.value;
  jar.delete({ name, path: "/portal/api" });
  return !!want && !!got && want.length === got.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got));
}

/** Redirect to a portal page (absolute, so it works behind the proxy). */
export function go(path: string) {
  return NextResponse.redirect(`${SITE_URL}/portal${path}`, 303);
}
