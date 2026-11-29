import { db } from "@/lib/db";
import { zohoStatus, CONNECT_REDIRECT, SIGNIN_REDIRECT } from "@/lib/zoho";
import { pickBooksOrg, syncNow, disconnectZoho } from "./actions";

const ERRORS: Record<string, string> = {
  keys: "The Zoho keys aren't on the server yet (step 2 below).",
  state: "That took too long or came from another tab. Click Connect Zoho again.",
  denied: "Zoho didn't give access. Click Connect Zoho and choose Accept.",
  connect: "Zoho didn't accept the connection. Check that the keys and the redirect addresses match the API console, then try again.",
};

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; connected?: string; saved?: string; synced?: string; failed?: string; disconnected?: string }>;
}) {
  const sp = await searchParams;
  const z = await zohoStatus();
  const [boarders, linked] = await Promise.all([
    db.user.count({ where: { role: "BOARDER", active: true } }),
    db.user.count({ where: { role: "BOARDER", active: true, zohoBooksId: { not: null } } }),
  ]);
  const [syncAt, syncOk, syncFailed] = z.lastSync.split("|");

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Integrations</h1>
          <p className="sub">Zoho CRM and Zoho Books. The portal stays the main record; Zoho gets copies.</p>
        </div>
      </div>

      {sp.error && ERRORS[sp.error] && <p className="msg-err">{ERRORS[sp.error]}</p>}
      {sp.connected && <p className="msg-ok">Zoho is connected.{z.booksOrgs.length > 1 && !z.booksOrgId ? " Pick your Zoho Books organization below." : " Now sync your boarders."}</p>}
      {sp.saved && <p className="msg-ok">Saved.</p>}
      {sp.synced !== undefined && <p className={Number(sp.failed) ? "msg-err" : "msg-ok"}>Synced {sp.synced} boarder{sp.synced === "1" ? "" : "s"}{Number(sp.failed) ? `; ${sp.failed} had a problem (details in the server log)` : ""}.</p>}
      {sp.disconnected && <p className="msg-ok">Zoho disconnected.</p>}

      <div className="card">
        <h2>Zoho</h2>
        {!z.configured ? (
          <p className="muted">Not set up yet. Follow the steps below.</p>
        ) : !z.connected ? (
          <>
            <p className="muted" style={{ marginBottom: ".7rem" }}>The keys are on the server. Connect your Bucks Haven Zoho account (sign in as its admin and choose Accept).</p>
            <a className="btn btn--gold" href="/portal/api/zoho/connect">Connect Zoho</a>
          </>
        ) : (
          <>
            <p style={{ marginBottom: ".5rem" }}><span className="badge badge--green">connected</span> {z.crmOrg ? <>CRM: <strong>{z.crmOrg}</strong></> : null}</p>
            {z.booksOrgs.length === 0 ? (
              <p className="msg-err">No Zoho Books organization was found on this Zoho account. Set up Zoho Books, then click Reconnect.</p>
            ) : (
              <form action={pickBooksOrg} style={{ display: "flex", gap: ".5rem", alignItems: "end", flexWrap: "wrap", marginBottom: ".7rem" }}>
                <label className="fld" style={{ margin: 0 }}>Zoho Books organization
                  <select name="org" defaultValue={z.booksOrgId} required>
                    <option value="" disabled>Choose…</option>
                    {z.booksOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </label>
                <button className="btn btn--ghost btn--sm">Save</button>
              </form>
            )}
            <p className="muted" style={{ marginBottom: ".7rem" }}>
              {linked} of {boarders} active boarders are linked to Zoho Books.
              {syncAt ? ` Last full sync ${new Date(syncAt).toLocaleString("en-US", { timeZone: "America/New_York" })}: ${syncOk} ok${Number(syncFailed) ? `, ${syncFailed} with problems` : ""}.` : ""}
            </p>
            <div style={{ display: "flex", gap: ".5rem", flexWrap: "wrap" }}>
              <form action={syncNow}><button className="btn btn--gold" disabled={!z.booksOrgId}>Sync all boarders now</button></form>
              <a className="btn btn--ghost" href="/portal/api/zoho/connect">Reconnect</a>
              <form action={disconnectZoho}><button className="btn btn--ghost">Disconnect</button></form>
            </div>
          </>
        )}
      </div>

      <div className="grid grid--2">
        <div className="card">
          <h2>What it does</h2>
          <ul style={{ paddingLeft: "1.1rem", fontSize: ".9rem", lineHeight: 1.7 }}>
            <li><strong>Tour requests</strong> from the website become <strong>Leads</strong> in Zoho CRM (the email to the farm still goes out).</li>
            <li><strong>Boarders</strong> become <strong>Contacts</strong> in CRM and <strong>Customers</strong> in Zoho Books, when added or edited here or with “Sync all boarders now”. Invoices go to the boarder's billing email if set.</li>
            <li><strong>Invoices</strong> made in Zoho Books show on each boarder's portal page, with a link to view and pay.</li>
            <li><strong>Sign in with Zoho</strong> on the login page, for anyone whose Zoho email matches their portal account.</li>
          </ul>
        </div>
        <div className="card">
          <h2>Monthly board in Zoho Books</h2>
          <ol style={{ paddingLeft: "1.1rem", fontSize: ".9rem", lineHeight: 1.7 }}>
            <li>Sync your boarders (button above) so each is a customer in Books.</li>
            <li>In Books: <strong>Sales → Recurring Invoices → New</strong>.</li>
            <li>Pick the boarder, add the board item and price, <strong>Repeat every: Month</strong>, start on the <strong>1st</strong> of next month, <strong>Payment terms: Due on Receipt</strong>, and choose to send it automatically.</li>
            <li>Repeat for each boarder. Books makes and emails the invoice on the 1st every month.</li>
            <li>To take card payments: <strong>Settings → Online Payments</strong> in Books (for example Stripe).</li>
          </ol>
        </div>
      </div>

      <div className="card">
        <h2>Setup (once)</h2>
        <ol style={{ paddingLeft: "1.1rem", fontSize: ".9rem", lineHeight: 1.8 }}>
          <li>In <strong>api-console.zoho.com</strong> (signed in to the Bucks Haven Zoho account): Add Client → Server-based Applications. Homepage URL <code>https://buckshavenfarm.com</code>. Authorized redirect URIs:<br />
            <code>{CONNECT_REDIRECT}</code><br /><code>{SIGNIN_REDIRECT}</code></li>
          <li>On the server (DigitalOcean → rowan-apps → Access → Launch Droplet Console):<br />
            <code>sudo buckshavenfarm-secret ZOHO_CLIENT_ID</code><br /><code>sudo buckshavenfarm-secret ZOHO_CLIENT_SECRET</code> {z.configured ? <span className="badge badge--green">done</span> : <span className="badge badge--amber">to do</span>}</li>
          <li>Click <strong>Connect Zoho</strong> above.</li>
        </ol>
      </div>
    </>
  );
}
