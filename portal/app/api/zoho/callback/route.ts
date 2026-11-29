import { getSession } from "@/lib/auth";
import { exchangeCode, saveConnection, CONNECT_REDIRECT } from "@/lib/zoho";
import { checkState, go } from "@/lib/oauthState";

export const dynamic = "force-dynamic";

/** Zoho sends the admin back here after they approve the connection. */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s || s.role !== "ADMIN") return go("/login");
  const url = new URL(req.url);
  if (!(await checkState("bhf_zoho_connect", url.searchParams.get("state")))) return go("/admin/integrations?error=state");
  const code = url.searchParams.get("code");
  if (!code) return go("/admin/integrations?error=denied");
  try {
    const tok = await exchangeCode(url.searchParams.get("accounts-server") || "", code, CONNECT_REDIRECT);
    await saveConnection(url.searchParams.get("accounts-server") || "", tok);
  } catch (e) {
    console.error("[zoho] connect failed:", (e as Error).message);
    return go("/admin/integrations?error=connect");
  }
  return go("/admin/integrations?connected=1");
}
