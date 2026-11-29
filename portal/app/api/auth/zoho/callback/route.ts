import { db } from "@/lib/db";
import { createSession, homeFor } from "@/lib/auth";
import { signInEmail } from "@/lib/zoho";
import { checkState, go } from "@/lib/oauthState";

export const dynamic = "force-dynamic";

/** Back from Zoho: sign in the portal account with the same email, if there is one. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!(await checkState("bhf_zoho_signin", url.searchParams.get("state")))) return go("/login?zoho=expired");
  const code = url.searchParams.get("code");
  if (!code) return go("/login");
  let email: string | null = null;
  try {
    email = await signInEmail(url.searchParams.get("accounts-server") || "", code);
  } catch (e) {
    console.error("[zoho] sign-in failed:", (e as Error).message);
  }
  if (!email) return go("/login?zoho=failed");
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.active) return go("/login?zoho=nomatch");
  await createSession(user);
  return go(homeFor(user.role));
}
