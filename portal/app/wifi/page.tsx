import { headers } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import {
  WIFI_LEVELS,
  parseWifiContext,
  releaseDevice,
  todaysWifiCode,
  wifiContext,
  wifiExpiry,
  wifiLevelForRole,
  wifiThrottle,
  type WifiLevel,
} from "@/lib/wifi";

export const metadata = { title: "Wi-Fi | Bucks Haven Farm", robots: { index: false, follow: false } };

const ERRORS: Record<string, string> = {
  busy: "Too many tries. Wait a few minutes and try again.",
  login: "Wrong email or password. Visiting? Use the visitor form instead.",
  name: "Enter your name.",
  email: "Enter a valid email address.",
  phone: "Enter your phone number.",
  code: "That Wi-Fi code isn't right. Ask at the barn for today's code.",
};

type Result = { error?: string; done?: { name: string; level: string; until: string } };

async function record(level: WifiLevel, who: { userId?: string; name: string; email?: string; phone?: string }, ctxRaw: unknown): Promise<Result> {
  const h = await headers();
  const context = parseWifiContext(ctxRaw);
  const expiresAt = wifiExpiry(level);
  const released = await releaseDevice(context, Math.max(60, Math.round((expiresAt.getTime() - Date.now()) / 1000)));
  await db.wifiSession.create({
    data: {
      userId: who.userId ?? null,
      level,
      name: who.name.slice(0, 200),
      email: who.email?.slice(0, 200) || null,
      phone: who.phone?.slice(0, 50) || null,
      context: JSON.stringify(context),
      ip: (h.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64) || null,
      userAgent: (h.get("user-agent") ?? "").slice(0, 400) || null,
      released,
      expiresAt,
    },
  });
  const until =
    level === "visitor"
      ? "midnight tonight"
      : expiresAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });
  return { done: { name: who.name, level: WIFI_LEVELS[level].label, until } };
}

async function ip(): Promise<string> {
  return ((await headers()).get("x-forwarded-for") ?? "local").split(",")[0].trim();
}

async function signIn(formData: FormData): Promise<Result> {
  if (!wifiThrottle(`acct:${await ip()}`)) return { error: "busy" };
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const user = email ? await db.user.findUnique({ where: { email } }) : null;
  if (!user || !user.active || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    return { error: "login" };
  }
  return record(wifiLevelForRole(user.role), { userId: user.id, name: user.name, email: user.email }, formData.get("ctx"));
}

async function visitor(formData: FormData): Promise<Result> {
  if (!wifiThrottle(`visit:${await ip()}`)) return { error: "busy" };
  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const phone = String(formData.get("phone") || "").trim();
  const code = String(formData.get("code") || "").replace(/\D/g, "");
  if (name.length < 2 || /https?:|www\./i.test(name)) return { error: "name" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "email" };
  if (phone.replace(/\D/g, "").length < 7) return { error: "phone" };
  if (code !== (await todaysWifiCode())) return { error: "code" };
  return record("visitor", { name, email, phone }, formData.get("ctx"));
}

// Server action used by both forms; which one is in the "form" field.
async function submit(formData: FormData) {
  "use server";
  const result = formData.get("form") === "visitor" ? await visitor(formData) : await signIn(formData);
  const ctx = String(formData.get("ctx") || "{}");
  const q = new URLSearchParams(parseWifiContext(ctx));
  if (result.error) {
    q.set("err", result.error);
    q.set("tab", formData.get("form") === "visitor" ? "visitor" : "account");
  } else if (result.done) {
    q.set("ok", `${result.done.name}|${result.done.level}|${result.done.until}`);
  }
  redirect(`/wifi?${q.toString()}`);
}

export default async function WifiPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { err, ok, tab, ...routerParams } = params;
  const ctx = JSON.stringify(wifiContext(routerParams));
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;
  const error = ERRORS[one(err) ?? ""];
  const okVal = one(ok);
  const visitorTab = one(tab) === "visitor";

  if (okVal) {
    const [name, level, until] = okVal.split("|");
    return (
      <div className="login-wrap">
        <div className="login-card" style={{ textAlign: "center" }}>
          <img src="/portal/logo-mark.svg" alt="" />
          <h1>You&apos;re connected</h1>
          <p>Welcome, {name?.split(" ")[0]}. {level} Wi-Fi until {until}.</p>
          <p className="muted" style={{ fontSize: ".86rem" }}>You can close this page.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <img src="/portal/logo-mark.svg" alt="" />
        <h1>Bucks Haven Farm Wi-Fi</h1>
        {error && <p className="msg-err">{error}</p>}

        <details open={!visitorTab}>
          <summary style={{ fontWeight: 600, cursor: "pointer", margin: ".6rem 0" }}>Boarders and farm staff</summary>
          <form action={submit}>
            <input type="hidden" name="form" value="account" />
            <input type="hidden" name="ctx" value={ctx} />
            <label className="fld">Email<input type="email" name="email" required autoComplete="email" /></label>
            <label className="fld">Password<input type="password" name="password" required autoComplete="current-password" /></label>
            <button className="btn btn--gold" style={{ width: "100%", marginTop: ".4rem" }}>Connect</button>
            <p style={{ textAlign: "center", fontSize: ".82rem", marginTop: ".5rem" }}><a href="/portal/forgot">Forgot your password?</a></p>
          </form>
        </details>

        <details open={visitorTab}>
          <summary style={{ fontWeight: 600, cursor: "pointer", margin: ".6rem 0" }}>Visiting today</summary>
          <form action={submit}>
            <input type="hidden" name="form" value="visitor" />
            <input type="hidden" name="ctx" value={ctx} />
            <label className="fld">Your name<input name="name" required maxLength={200} autoComplete="name" /></label>
            <label className="fld">Email<input type="email" name="email" required maxLength={200} autoComplete="email" /></label>
            <label className="fld">Phone<input type="tel" name="phone" required maxLength={50} autoComplete="tel" /></label>
            <label className="fld">Today&apos;s Wi-Fi code (posted in the barn)<input name="code" required inputMode="numeric" maxLength={8} autoComplete="off" /></label>
            <button className="btn btn--gold" style={{ width: "100%", marginTop: ".4rem" }}>Connect for today</button>
          </form>
        </details>
      </div>
    </div>
  );
}
