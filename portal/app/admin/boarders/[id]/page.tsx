import Link from "next/link";
import { notFound } from "next/navigation";
import Invoices from "@/components/Invoices";
import { cookies } from "next/headers";
import { mailConfigured } from "@/lib/mail";
import { db } from "@/lib/db";
import {
  updateBoarder, addEmergencyContact, deleteEmergencyContact, resetBoarderPassword, resendWelcome, makeSetupLink,
} from "../actions";

const WELCOME_MSG: Record<string, [string, boolean]> = {
  sent: ["Welcome email sent.", true],
  logged: ["Email isn't set up on the server yet, so the welcome email was only saved to the server log. Use “Get a set-password link” below and text it to them.", false],
  failed: ["The welcome email couldn't be sent. Use “Get a set-password link” below and text it to them.", false],
};

export default async function BoarderDetail({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ welcome?: string; link?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const setupLink = sp.link ? (await cookies()).get(`bhf_link_${id}`)?.value : undefined;
  const boarder = await db.user.findUnique({
    where: { id },
    include: {
      horses: { include: { horse: true } },
      emergencyContacts: { orderBy: { priority: "asc" } },
    },
  });
  if (!boarder || boarder.role !== "BOARDER") notFound();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{boarder.name}</h1>
          <p className="sub">{boarder.email}{boarder.phone ? ` · ${boarder.phone}` : ""}</p>
        </div>
        <Link href="/admin/boarders" className="btn btn--ghost btn--sm">← All boarders</Link>
      </div>

      {sp.welcome && WELCOME_MSG[sp.welcome] && (
        <p className={WELCOME_MSG[sp.welcome][1] ? "msg-ok" : "msg-err"} style={{ marginBottom: "1rem" }}>{WELCOME_MSG[sp.welcome][0]}</p>
      )}

      <div className="card">
        <h2>Portal access</h2>
        <p className="muted" style={{ marginBottom: ".7rem" }}>
          {boarder.welcomeSentAt ? `Welcome email last sent ${boarder.welcomeSentAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}.` : "No welcome email sent yet."}
          {!mailConfigured() && " Email isn't set up on the server yet (ZEPTOMAIL_TOKEN), so emails only go to the server log."}
        </p>
        <div style={{ display: "flex", gap: ".5rem", flexWrap: "wrap" }}>
          <form action={resendWelcome.bind(null, boarder.id)}><button className="btn btn--gold btn--sm">{boarder.welcomeSentAt ? "Send welcome email again" : "Send welcome email"}</button></form>
          <form action={makeSetupLink.bind(null, boarder.id)}><button className="btn btn--ghost btn--sm">Get a set-password link</button></form>
        </div>
        {setupLink && (
          <div style={{ marginTop: ".8rem" }}>
            <label className="fld">Set-password link (works once, for 7 days; text or email it to them)
              <input readOnly value={setupLink} />
            </label>
          </div>
        )}
      </div>

      <Invoices user={boarder} title="Board invoices (Zoho Books)" />

      <div className="grid grid--2">
        <div>
          <div className="card">
            <h2>Account</h2>
            <form action={updateBoarder.bind(null, boarder.id)}>
              <label className="fld">Name<input name="name" defaultValue={boarder.name} required /></label>
              <div className="fld-row">
                <label className="fld">Phone<input name="phone" defaultValue={boarder.phone ?? ""} /></label>
                <label className="fld">Billing email<input name="billingEmail" defaultValue={boarder.billingEmail ?? ""} /></label>
              </div>
              <label className="check"><input type="checkbox" name="active" defaultChecked={boarder.active} /> Active</label>
              <button className="btn btn--gold">Save</button>
            </form>
            <hr className="divider" />
            <form action={resetBoarderPassword.bind(null, boarder.id)} style={{ display: "flex", gap: ".5rem", alignItems: "end" }}>
              <label className="fld" style={{ flex: 1, marginBottom: 0 }}>
                Reset password (min 8 chars)
                <input name="password" minLength={8} />
              </label>
              <button className="btn btn--ghost btn--sm" style={{ marginBottom: ".1rem" }}>Reset</button>
            </form>
          </div>

          <div className="card">
            <h2>Horses</h2>
            {boarder.horses.length === 0 && <p className="muted">No horses linked. Link from the horse's page.</p>}
            {boarder.horses.map(({ horse }) => (
              <p key={horse.id} style={{ padding: ".4rem 0", borderBottom: "1px solid var(--line)" }}>
                <Link href={`/admin/horses/${horse.id}`} style={{ fontWeight: 600, color: "var(--green-900)" }}>{horse.name}</Link>
                {horse.stall && <span className="muted"> · Stall {horse.stall}</span>}
              </p>
            ))}
          </div>
        </div>

        <div className="card">
          <h2>Emergency contacts</h2>
          <p className="muted" style={{ marginBottom: ".6rem" }}>Called in order when this boarder can't be reached.</p>
          {boarder.emergencyContacts.length === 0 && <p className="muted">None on file — add at least one.</p>}
          {boarder.emergencyContacts.map((c) => (
            <div key={c.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--line)", padding: ".45rem 0" }}>
              <span><strong>{c.priority}.</strong> {c.name} · {c.phone}{c.relation ? <span className="muted"> ({c.relation})</span> : null}</span>
              <form action={deleteEmergencyContact.bind(null, boarder.id, c.id)}>
                <button className="btn btn--danger btn--sm">Remove</button>
              </form>
            </div>
          ))}
          <form action={addEmergencyContact.bind(null, boarder.id)} style={{ marginTop: ".8rem" }}>
            <div className="fld-row--3 fld-row">
              <label className="fld">Name<input name="name" required /></label>
              <label className="fld">Phone<input name="phone" required /></label>
              <label className="fld">Relation<input name="relation" placeholder="spouse, trainer…" /></label>
            </div>
            <button className="btn btn--sm">Add Contact</button>
          </form>
        </div>
      </div>
    </>
  );
}
