import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { createSession, getSession, homeFor } from "@/lib/auth";
import { zohoConfigured } from "@/lib/zoho";

async function login(formData: FormData) {
  "use server";
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const user = await db.user.findUnique({ where: { email } });
  // Accounts without a password yet set one at /setup with the setup code.
  if (!user || !user.active || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    redirect("/login?error=1");
  }
  await createSession(user);
  redirect(homeFor(user.role));
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; zoho?: string }>;
}) {
  const session = await getSession();
  if (session) redirect(homeFor(session.role));
  const { error, zoho } = await searchParams;
  const zohoMsg: Record<string, string> = {
    nomatch: "That Zoho account's email isn't on the portal. Sign in with your password, or ask the barn office to use your Zoho email.",
    failed: "Zoho sign-in didn't work. Please try again or use your password.",
    expired: "That sign-in took too long. Please try again.",
  };

  return (
    <div className="login-wrap">
      <form className="login-card" action={login}>
        <img src="/portal/logo-mark.svg" alt="" />
        <h1>Bucks Haven Farm</h1>
        <label className="fld">
          Email
          <input type="email" name="email" required autoComplete="email" autoFocus />
        </label>
        <label className="fld">
          Password
          <input type="password" name="password" required autoComplete="current-password" />
        </label>
        {error && <p className="msg-err">Wrong email or password — try again.</p>}
        {zoho && zohoMsg[zoho] && <p className="msg-err">{zohoMsg[zoho]}</p>}
        <button className="btn btn--gold" style={{ width: "100%", marginTop: ".4rem" }}>
          Sign In
        </button>
        {zohoConfigured() && (
          <a className="btn btn--ghost" href="/portal/api/auth/zoho/start" style={{ width: "100%", marginTop: ".6rem", justifyContent: "center" }}>
            Sign in with Zoho
          </a>
        )}
        <p style={{ textAlign: "center", marginTop: "1rem", fontSize: ".86rem" }}>
          <a href="/portal/forgot">Forgot your password?</a> · First time? <a href="/portal/setup">Set your password</a>
        </p>
      </form>
    </div>
  );
}
