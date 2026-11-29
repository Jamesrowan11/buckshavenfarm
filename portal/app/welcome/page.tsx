import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { createSession, homeFor } from "@/lib/auth";
import { findLoginLink, useLoginLinks } from "@/lib/welcome";
import { MIN_PASSWORD } from "@/lib/password";

/* Set a password from a welcome email or a "forgot password" email. */

async function setPassword(formData: FormData) {
  "use server";
  const t = String(formData.get("t") || "");
  const password = String(formData.get("password") || "");
  const confirm = String(formData.get("confirm") || "");
  const back = (e: string) => redirect(`/welcome?t=${encodeURIComponent(t)}&error=${e}`);
  if (password.length < MIN_PASSWORD) back("short");
  if (password.length > 200) back("long");
  if (password !== confirm) back("match");
  const link = await findLoginLink(t);
  if (!link) redirect("/welcome?error=expired");
  await db.user.update({ where: { id: link.userId }, data: { passwordHash: await bcrypt.hash(password, 12) } });
  await useLoginLinks(link.userId);
  await createSession(link.user);
  redirect(homeFor(link.user.role) + "?welcome=1");
}

const ERRORS: Record<string, string> = {
  short: `The password must be at least ${MIN_PASSWORD} characters.`,
  long: "That password is too long.",
  match: "The two passwords don't match.",
};

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ t?: string; error?: string }> }) {
  const { t = "", error } = await searchParams;
  const link = t ? await findLoginLink(t) : null;

  return (
    <div className="login-wrap">
      {link ? (
        <form className="login-card" action={setPassword}>
          <img src="/portal/logo-mark.svg" alt="" />
          <h1>{link.purpose === "welcome" ? `Welcome, ${link.user.name.split(/\s+/)[0]}!` : "Choose a new password"}</h1>
          <p className="muted" style={{ textAlign: "center", marginBottom: "1rem", fontSize: ".9rem" }}>
            {link.purpose === "welcome" ? "Choose a password for your Bucks Haven Farm portal." : "For your Bucks Haven Farm portal."}<br />
            You'll sign in with <strong>{link.user.email}</strong>.
          </p>
          <input type="hidden" name="t" value={t} />
          <input type="email" value={link.user.email} autoComplete="username" readOnly hidden />
          <label className="fld">New password
            <input type="password" name="password" required minLength={MIN_PASSWORD} autoComplete="new-password" autoFocus />
          </label>
          <label className="fld">Type it again
            <input type="password" name="confirm" required minLength={MIN_PASSWORD} autoComplete="new-password" />
          </label>
          {error && ERRORS[error] && <p className="msg-err">{ERRORS[error]}</p>}
          <button className="btn btn--gold" style={{ width: "100%", marginTop: ".4rem" }}>Save and sign in</button>
        </form>
      ) : (
        <div className="login-card">
          <img src="/portal/logo-mark.svg" alt="" />
          <h1>This link has expired</h1>
          <p className="muted" style={{ textAlign: "center", fontSize: ".9rem" }}>
            Links work once, for a limited time. Get a new one below, or call the barn office at (301) 440-7800.
          </p>
          <a className="btn btn--gold" href="/portal/forgot" style={{ width: "100%", marginTop: "1rem", justifyContent: "center" }}>Email me a new link</a>
          <p style={{ textAlign: "center", marginTop: "1rem", fontSize: ".86rem" }}><a href="/portal/login">Back to sign in</a></p>
        </div>
      )}
    </div>
  );
}
