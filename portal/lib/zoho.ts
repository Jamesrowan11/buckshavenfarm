/**
 * Zoho CRM + Zoho Books for Bucks Haven Farm.
 *
 * The portal stays the main record; Zoho gets copies:
 *   - website tour requests  -> CRM Leads
 *   - boarders               -> CRM Contacts + Books customers
 *   - monthly board invoices are made by Zoho Books (recurring invoices);
 *     the portal shows each boarder theirs.
 * Plus "Sign in with Zoho" on the login page (see app/api/auth/zoho).
 *
 * Setup: a "Server-based Application" in api-console.zoho.com, its keys on the
 * server (sudo buckshavenfarm-secret ZOHO_CLIENT_ID / ZOHO_CLIENT_SECRET), then
 * Admin -> Integrations -> Connect Zoho. The refresh token is kept in the
 * database, encrypted with a key derived from AUTH_SECRET.
 */
import crypto from "node:crypto";
import { db } from "./db";

export const SITE_URL = (process.env.SITE_URL || "https://buckshavenfarm.com").replace(/\/$/, "");
export const CONNECT_REDIRECT = `${SITE_URL}/portal/api/zoho/callback`;
export const SIGNIN_REDIRECT = `${SITE_URL}/portal/api/auth/zoho/callback`;

const SCOPES = [
  "ZohoCRM.modules.leads.CREATE",
  "ZohoCRM.modules.contacts.ALL",
  "ZohoCRM.org.READ",
  "ZohoBooks.contacts.ALL",
  "ZohoBooks.invoices.READ",
  "ZohoBooks.settings.READ",
].join(",");

// Local tests point these at a fake Zoho; ignored in production.
const TEST = process.env.NODE_ENV !== "production";
const DEFAULT_ACCOUNTS = (TEST && process.env.ZOHO_TEST_ACCOUNTS) || "https://accounts.zoho.com";

export function zohoConfigured(): boolean {
  return !!(process.env.ZOHO_CLIENT_ID && process.env.ZOHO_CLIENT_SECRET);
}

/** Only real Zoho account servers (zoho.com, .eu, .in, .com.au, .jp, .ca, .sa, zohocloud.ca...). */
export function safeAccountsServer(v: string | null | undefined): string {
  const s = String(v || "").replace(/\/$/, "");
  if (/^https:\/\/accounts\.zoho(cloud)?\.[a-z.]{2,10}$/.test(s)) return s;
  if (TEST && process.env.ZOHO_TEST_ACCOUNTS && s === process.env.ZOHO_TEST_ACCOUNTS) return s;
  return DEFAULT_ACCOUNTS;
}

function safeApiDomain(v: string | null | undefined): string {
  const s = String(v || "").replace(/\/$/, "");
  if (/^https:\/\/www\.zohoapis\.[a-z.]{2,10}$/.test(s)) return s;
  if (TEST && process.env.ZOHO_TEST_API && s === process.env.ZOHO_TEST_API) return s;
  return "https://www.zohoapis.com";
}

// ---------------------------------------------------------------- settings
async function getSetting(key: string): Promise<string> {
  return (await db.setting.findUnique({ where: { key } }))?.value ?? "";
}
async function setSetting(key: string, value: string) {
  await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

function encKey() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return crypto.createHash("sha256").update("zoho-token:" + s).digest();
}
function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", encKey(), iv);
  const out = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), out].map((b) => b.toString("base64")).join(".");
}
function decrypt(box: string): string {
  const [iv, tag, data] = box.split(".").map((p) => Buffer.from(p, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", encKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}

export type ZohoStatus = {
  configured: boolean;
  connected: boolean;
  crmOrg: string;
  booksOrgId: string;
  booksOrgName: string;
  booksOrgs: { id: string; name: string }[];
  lastSync: string;
};

export async function zohoStatus(): Promise<ZohoStatus> {
  const rows = await db.setting.findMany({ where: { key: { startsWith: "zoho." } } });
  const v = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  let booksOrgs: { id: string; name: string }[] = [];
  try { booksOrgs = JSON.parse(v["zoho.booksOrgs"] || "[]"); } catch { /* ignore */ }
  return {
    configured: zohoConfigured(),
    connected: !!v["zoho.refresh"],
    crmOrg: v["zoho.crmOrg"] || "",
    booksOrgId: v["zoho.booksOrgId"] || "",
    booksOrgName: booksOrgs.find((o) => o.id === v["zoho.booksOrgId"])?.name || "",
    booksOrgs,
    lastSync: v["zoho.lastSync"] || "",
  };
}

// ---------------------------------------------------------------- OAuth
export function authorizeUrl(scope: string, redirectUri: string, state: string, offline: boolean): string {
  const q = new URLSearchParams({
    scope,
    client_id: process.env.ZOHO_CLIENT_ID || "",
    response_type: "code",
    redirect_uri: redirectUri,
    state,
    ...(offline ? { access_type: "offline", prompt: "consent" } : {}),
  });
  return `${DEFAULT_ACCOUNTS}/oauth/v2/auth?${q}`;
}

export function connectUrl(state: string) {
  return authorizeUrl(SCOPES, CONNECT_REDIRECT, state, true);
}

type TokenResponse = { access_token?: string; refresh_token?: string; api_domain?: string; expires_in?: number; error?: string };

export async function exchangeCode(accountsServer: string, code: string, redirectUri: string): Promise<TokenResponse> {
  const q = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: process.env.ZOHO_CLIENT_ID || "",
    client_secret: process.env.ZOHO_CLIENT_SECRET || "",
    redirect_uri: redirectUri,
    code,
  });
  const res = await fetch(`${safeAccountsServer(accountsServer)}/oauth/v2/token?${q}`, { method: "POST", cache: "no-store" });
  return (await res.json()) as TokenResponse;
}

/** Store a new connection (from the admin's Connect Zoho), then look up the CRM and Books organizations. */
export async function saveConnection(accountsServer: string, tok: TokenResponse) {
  if (!tok.refresh_token) throw new Error(tok.error ? `Zoho said: ${tok.error}` : "Zoho didn't return a refresh token.");
  await setSetting("zoho.accounts", safeAccountsServer(accountsServer));
  await setSetting("zoho.api", safeApiDomain(tok.api_domain));
  await setSetting("zoho.refresh", encrypt(tok.refresh_token));
  cached = tok.access_token ? { token: tok.access_token, until: Date.now() + ((tok.expires_in ?? 3600) - 120) * 1000 } : null;

  let crmOrg = "";
  try {
    const org = await zohoApi<{ org?: { company_name?: string }[] }>("GET", "/crm/v2/org");
    crmOrg = org.org?.[0]?.company_name || "Connected";
  } catch (e) {
    console.warn("[zoho] CRM org lookup:", (e as Error).message);
  }
  await setSetting("zoho.crmOrg", crmOrg);

  const books = await zohoApi<{ organizations?: { organization_id: string; name: string }[] }>("GET", "/books/v3/organizations").catch(() => ({ organizations: [] }));
  const orgs = (books.organizations || []).map((o) => ({ id: String(o.organization_id), name: o.name }));
  await setSetting("zoho.booksOrgs", JSON.stringify(orgs));
  const current = await getSetting("zoho.booksOrgId");
  if (!orgs.some((o) => o.id === current)) await setSetting("zoho.booksOrgId", orgs.length === 1 ? orgs[0].id : "");
}

export async function chooseBooksOrg(id: string) {
  const { booksOrgs } = await zohoStatus();
  if (!booksOrgs.some((o) => o.id === id)) throw new Error("Unknown Zoho Books organization.");
  await setSetting("zoho.booksOrgId", id);
}

export async function disconnect() {
  const refresh = await getSetting("zoho.refresh");
  if (refresh) {
    try {
      await fetch(`${safeAccountsServer(await getSetting("zoho.accounts"))}/oauth/v2/token/revoke?token=${encodeURIComponent(decrypt(refresh))}`, { method: "POST" });
    } catch { /* still forget it locally */ }
  }
  await db.setting.deleteMany({ where: { key: { in: ["zoho.refresh", "zoho.crmOrg", "zoho.booksOrgs", "zoho.booksOrgId", "zoho.api", "zoho.accounts"] } } });
  cached = null;
}

let cached: { token: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token;
  const refresh = await getSetting("zoho.refresh");
  if (!refresh) throw new Error("Zoho isn't connected.");
  const q = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: process.env.ZOHO_CLIENT_ID || "",
    client_secret: process.env.ZOHO_CLIENT_SECRET || "",
    refresh_token: decrypt(refresh),
  });
  const res = await fetch(`${safeAccountsServer(await getSetting("zoho.accounts"))}/oauth/v2/token?${q}`, { method: "POST", cache: "no-store" });
  const tok = (await res.json()) as TokenResponse;
  if (!tok.access_token) throw new Error(`Zoho sign-in expired (${tok.error || res.status}). Reconnect on Admin -> Integrations.`);
  cached = { token: tok.access_token, until: Date.now() + ((tok.expires_in ?? 3600) - 120) * 1000 };
  return cached.token;
}

export async function zohoApi<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const api = safeApiDomain(await getSetting("zoho.api"));
  const res = await fetch(api + path, {
    method,
    headers: { Authorization: `Zoho-oauthtoken ${await accessToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json: any = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  if (!res.ok || (typeof json.code === "number" && json.code !== 0)) {
    throw new Error(`Zoho ${method} ${path.split("?")[0]}: ${res.status} ${json.message || json.data?.[0]?.message || text.slice(0, 200)}`);
  }
  return json as T;
}

const splitName = (full: string) => {
  const parts = full.trim().split(/\s+/);
  const last = parts.length > 1 ? parts.pop()! : parts[0] || "Unknown";
  return { first: parts.length ? parts.join(" ") : "", last };
};

// ---------------------------------------------------------------- CRM
/** A website tour request becomes a CRM lead. Never throws: the farm still gets the email. */
export async function crmAddTourLead(r: { name: string; email: string; phone: string; interest: string; message: string }) {
  try {
    if (!(await getSetting("zoho.refresh"))) return;
    const { first, last } = splitName(r.name);
    await zohoApi("POST", "/crm/v2/Leads", {
      data: [{
        First_Name: first, Last_Name: last, Email: r.email, Phone: r.phone || undefined,
        Company: r.name, Lead_Source: "Website", Description: `Interest: ${r.interest}\n\n${r.message}`.slice(0, 32000),
      }],
      trigger: ["workflow"],
    });
  } catch (e) {
    console.error("[zoho] tour request -> CRM lead failed:", (e as Error).message);
  }
}

// ---------------------------------------------------------------- boarders
type Boarder = { id: string; name: string; email: string; phone: string | null; billingEmail: string | null; zohoCrmId: string | null; zohoBooksId: string | null };

/** Make sure a boarder exists as a CRM contact and a Books customer; remembers the ids. */
export async function syncBoarder(u: Boarder): Promise<void> {
  const { first, last } = splitName(u.name);
  const updates: { zohoCrmId?: string; zohoBooksId?: string } = {};

  const crm = await zohoApi<{ data?: { details?: { id?: string } }[] }>("POST", "/crm/v2/Contacts/upsert", {
    data: [{ First_Name: first, Last_Name: last, Email: u.email, Phone: u.phone || undefined, Lead_Source: "Boarder" }],
    duplicate_check_fields: ["Email"],
  });
  const crmId = crm.data?.[0]?.details?.id;
  if (crmId && crmId !== u.zohoCrmId) updates.zohoCrmId = crmId;

  const org = await getSetting("zoho.booksOrgId");
  if (org) {
    const billTo = u.billingEmail || u.email;
    const person = { first_name: first, last_name: last, email: billTo, phone: u.phone || "", is_primary_contact: true };
    let id = u.zohoBooksId;
    if (!id) {
      const found = await zohoApi<{ contacts?: { contact_id: string }[] }>("GET",
        `/books/v3/contacts?organization_id=${org}&contact_type=customer&email=${encodeURIComponent(billTo)}`);
      id = found.contacts?.[0]?.contact_id ?? null;
    }
    if (id) {
      await zohoApi("PUT", `/books/v3/contacts/${id}?organization_id=${org}`, { contact_name: u.name });
    } else {
      const made = await zohoApi<{ contact?: { contact_id: string } }>("POST", `/books/v3/contacts?organization_id=${org}`, {
        contact_name: u.name, contact_type: "customer", contact_persons: [person],
      });
      id = made.contact?.contact_id ?? null;
    }
    if (id && id !== u.zohoBooksId) updates.zohoBooksId = id;
  }
  if (Object.keys(updates).length) await db.user.update({ where: { id: u.id }, data: updates });
}

/** After a boarder is added or edited. Never throws; problems go to the log. */
export async function syncBoarderQuietly(userId: string) {
  try {
    if (!(await getSetting("zoho.refresh"))) return;
    const u = await db.user.findUnique({ where: { id: userId } });
    if (u && u.role === "BOARDER" && u.active) await syncBoarder(u);
  } catch (e) {
    console.error("[zoho] boarder sync failed:", (e as Error).message);
  }
}

export async function syncAllBoarders(): Promise<{ ok: number; failed: string[] }> {
  const boarders = await db.user.findMany({ where: { role: "BOARDER", active: true }, orderBy: { name: "asc" } });
  const failed: string[] = [];
  let ok = 0;
  for (const b of boarders) {
    try { await syncBoarder(b); ok++; } catch (e) { failed.push(`${b.name}: ${(e as Error).message}`); }
  }
  await setSetting("zoho.lastSync", `${new Date().toISOString()}|${ok}|${failed.length}`);
  return { ok, failed };
}

// ---------------------------------------------------------------- invoices
export type Invoice = {
  id: string; number: string; date: string; due: string; total: number; balance: number; status: string; currency: string; url: string;
};

/** A boarder's invoices from Zoho Books (newest first), or null if Books isn't connected for them. */
export async function boarderInvoices(user: { zohoBooksId: string | null }): Promise<Invoice[] | null> {
  const org = await getSetting("zoho.booksOrgId");
  if (!org || !user.zohoBooksId || !(await getSetting("zoho.refresh"))) return null;
  const res = await zohoApi<{ invoices?: any[] }>("GET",
    `/books/v3/invoices?organization_id=${org}&customer_id=${encodeURIComponent(user.zohoBooksId)}&sort_column=date&sort_order=D&per_page=24`);
  return (res.invoices || [])
    .filter((i) => i.status !== "draft" && i.status !== "void")
    .map((i) => ({
      id: String(i.invoice_id), number: String(i.invoice_number || ""), date: String(i.date || ""), due: String(i.due_date || ""),
      total: Number(i.total || 0), balance: Number(i.balance || 0), status: String(i.status || ""),
      currency: String(i.currency_code || "USD"), url: /^https:\/\//.test(String(i.invoice_url || "")) ? String(i.invoice_url) : "",
    }));
}

// ---------------------------------------------------------------- sign in with Zoho
export function signInUrl(state: string) {
  return authorizeUrl("AaaServer.profile.Read", SIGNIN_REDIRECT, state, false);
}

/** The verified email of the Zoho user who just signed in. */
export async function signInEmail(accountsServer: string, code: string): Promise<string | null> {
  const tok = await exchangeCode(accountsServer, code, SIGNIN_REDIRECT);
  if (!tok.access_token) return null;
  const res = await fetch(`${safeAccountsServer(accountsServer)}/oauth/user/info`, {
    headers: { Authorization: `Zoho-oauthtoken ${tok.access_token}` }, cache: "no-store",
  });
  const info = (await res.json()) as { Email?: string };
  return info.Email ? info.Email.trim().toLowerCase() : null;
}
