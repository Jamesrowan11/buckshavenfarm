import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { sendPasswordReset } from "@/lib/welcome";

/* "Forgot your password?" Always answers the same way, so it can't be used to find out who has an account. */

const tries = new Map<string, { n: number; reset: number }>();
function tooMany(key: string, max: number) {
  const now = Date.now();
  const a = tries.get(key);
  if (!a || a.reset < now) { tries.set(key, { n: 1, reset: now + 15 * 60_000 }); return false; }
  a.n += 1;
  return a.n > max;
}

async function request(formData: FormData) {
  "use server";
  const ip = ((await headers()).get("x-forwarded-for") || "").split(",")[0].trim() || "local";
  const email = String(formData.get("email") || "").trim().toLowerCase().slice(0, 200);
  if (!tooMany("ip:" + ip, 10) && !tooMany("email:" + email, 3) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    try { await sendPasswordReset(email); } catch (e) { console.error("[forgot] failed:", (e as Error).message); }
  }
  redirect("/forgot?sent=1");
}

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return (
    <div className="login-wrap">
      <form className="login-card" action={request}>
        <img src="/portal/logo-mark.svg" alt="" />
        <h1>Forgot your password?</h1>
        {sent ? (
          <p className="msg-ok" style={{ textAlign: "center" }}>If that email has an account, we've sent it a link to set a new password. Check your inbox (and spam).</p>
        ) : (
          <>
            <p className="muted" style={{ textAlign: "center", marginBottom: "1rem", fontSize: ".9rem" }}>Enter your email and we'll send you a link.</p>
            <label className="fld">Email<input type="email" name="email" required autoComplete="email" autoFocus /></label>
            <button className="btn btn--gold" style={{ width: "100%", marginTop: ".4rem" }}>Email me a link</button>
          </>
        )}
        <p style={{ textAlign: "center", marginTop: "1rem", fontSize: ".86rem" }}><a href="/portal/login">Back to sign in</a></p>
      </form>
    </div>
  );
}
