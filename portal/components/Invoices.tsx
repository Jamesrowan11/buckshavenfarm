import { boarderInvoices, type Invoice } from "@/lib/zoho";

const money = (n: number, c: string) => new Intl.NumberFormat("en-US", { style: "currency", currency: c || "USD" }).format(n);
const day = (d: string) => (d ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");

function statusBadge(i: Invoice) {
  if (i.status === "paid") return <span className="badge badge--green">paid</span>;
  if (i.status === "overdue") return <span className="badge badge--red">overdue</span>;
  if (i.status === "partially_paid") return <span className="badge badge--amber">part paid</span>;
  return <span className="badge badge--amber">due</span>;
}

// The "Pay" / "View" buttons (to Zoho Books' invoice page) are hidden for now.
// To show them again: sudo buckshavenfarm-secret INVOICE_PAY_LINKS  (value: 1)
const PAY_LINKS = process.env.INVOICE_PAY_LINKS === "1";

/** Board invoices from Zoho Books for one boarder. Renders nothing if Books isn't set up for them. */
export default async function Invoices({ user, title = "Board invoices" }: { user: { zohoBooksId: string | null }; title?: string }) {
  let invoices: Invoice[] | null;
  try {
    invoices = await boarderInvoices(user);
  } catch (e) {
    console.error("[zoho] invoices:", (e as Error).message);
    return (
      <div className="card">
        <h2>{title}</h2>
        <p className="muted">Invoices can't be loaded right now. Please try again later.</p>
      </div>
    );
  }
  if (invoices === null) return null;
  const owed = invoices.reduce((s, i) => s + i.balance, 0);
  return (
    <div className="card">
      <h2>{title}</h2>
      <p className="muted" style={{ marginBottom: ".7rem" }}>
        Board is billed monthly and due on the 1st.{" "}
        {owed > 0 ? <strong style={{ color: "var(--green-900)" }}>Balance due: {money(owed, invoices[0]?.currency)}</strong> : invoices.length ? "You're all paid up — thank you!" : ""}
      </p>
      {invoices.length === 0 ? (
        <p className="empty">No invoices yet.</p>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl tbl--nowrap">
            <thead><tr><th>Invoice</th><th className="hide-sm">Date</th><th>Amount</th><th>Status</th>{PAY_LINKS && <th></th>}</tr></thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td>{i.number}<span className="show-sm muted"><br />{day(i.date)}</span></td>
                  <td className="hide-sm">{day(i.date)}</td>
                  <td>{money(i.total, i.currency)}{i.balance > 0 && i.balance !== i.total ? <span className="muted"> ({money(i.balance, i.currency)} left)</span> : null}</td>
                  <td>{statusBadge(i)}</td>
                  {PAY_LINKS && <td>{i.url ? <a className="btn btn--ghost btn--sm" href={i.url} target="_blank" rel="noopener noreferrer">{i.balance > 0 ? "Pay" : "View"}</a> : null}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
