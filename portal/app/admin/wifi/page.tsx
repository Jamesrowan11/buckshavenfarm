import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { WIFI_LEVELS, newWifiCode, todaysWifiCode, type WifiLevel } from "@/lib/wifi";

async function changeCode() {
  "use server";
  await requireRole("ADMIN");
  await newWifiCode();
  revalidatePath("/admin/wifi");
}

export default async function WifiAdminPage() {
  await requireRole("ADMIN");
  const code = await todaysWifiCode();
  const sessions = await db.wifiSession.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
  const now = new Date();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Guest Wi-Fi</h1>
          <p className="sub">
            Sign-in page: buckshavenfarm.com/portal/wifi. Boarders get 30 days, farm staff 90 days,
            visitors until midnight with today&apos;s code.
          </p>
        </div>
      </div>

      <div className="card" style={{ padding: "1.2rem", marginBottom: "1.2rem" }}>
        <div className="muted" style={{ fontSize: ".85rem" }}>Today&apos;s visitor code</div>
        <div style={{ fontSize: "2.4rem", fontWeight: 700, letterSpacing: ".3rem" }}>{code}</div>
        <p className="muted" style={{ fontSize: ".85rem" }}>A new code is made automatically every day. Post it in the barn office.</p>
        <form action={changeCode}>
          <button className="btn btn--ghost">Make a new code now</button>
        </form>
      </div>

      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Who</th><th>Level</th><th>Contact</th><th>Signed in</th><th>Access until</th></tr></thead>
          <tbody>
            {sessions.length === 0 && <tr><td colSpan={5} className="empty">No Wi-Fi sign-ins yet.</td></tr>}
            {sessions.map((s) => (
              <tr key={s.id}>
                <td style={{ fontWeight: 600 }}>{s.name}</td>
                <td>{WIFI_LEVELS[s.level as WifiLevel]?.label ?? s.level}</td>
                <td className="muted">{[s.email, s.phone].filter(Boolean).join(" · ") || "—"}</td>
                <td className="muted">{fmtDateTime(s.createdAt)}</td>
                <td>
                  <span className={`badge badge--${s.expiresAt > now ? "green" : "gray"}`}>{s.expiresAt > now ? "active" : "ended"}</span>{" "}
                  <span className="muted">{fmtDateTime(s.expiresAt)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
