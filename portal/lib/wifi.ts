/**
 * Farm guest Wi-Fi sign-in (buckshavenfarm.com/portal/wifi).
 *
 * The Starlink router's guest network sends new devices here (its "Landing
 * Page" setting) and keeps them in a sandbox that can only reach this website.
 * Levels:
 *   boarder  portal account (BOARDER)            30 days
 *   staff    portal account (EMPLOYEE or ADMIN)  90 days
 *   visitor  name + email + phone + today's code until midnight (farm time)
 *
 * Releasing the device from the sandbox after sign-in depends on how Starlink
 * lets a landing page do that, which isn't documented yet. `releaseDevice` is
 * the one place to connect it; until then (WIFI_RELEASE_MODE unset or "none")
 * sign-ins are recorded and shown to admins, and the network should be left
 * without sandboxing.
 */
import { randomInt } from "crypto";
import type { Role } from "@prisma/client";
import { db } from "./db";

export const FARM_TZ = "America/New_York";

export const WIFI_LEVELS = {
  boarder: { label: "Boarder", days: 30 },
  staff: { label: "Farm staff", days: 90 },
  visitor: { label: "Visitor", days: 0 }, // until midnight
} as const;

export type WifiLevel = keyof typeof WIFI_LEVELS;

export function wifiLevelForRole(role: Role): WifiLevel {
  return role === "BOARDER" ? "boarder" : "staff";
}

/** Today's date at the farm, "2026-12-20". */
export function farmDate(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FARM_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** The next midnight at the farm, as a real instant (handles daylight saving). */
export function nextFarmMidnight(at: Date = new Date()): Date {
  const [y, m, d] = farmDate(at).split("-").map(Number);
  // Midnight Eastern is 05:00 UTC in winter, 04:00 UTC in summer.
  for (const h of [4, 5]) {
    const t = new Date(Date.UTC(y, m - 1, d + 1, h));
    const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: FARM_TZ, hour: "numeric", hourCycle: "h23" }).format(t));
    if (hour === 0) return t;
  }
  return new Date(Date.UTC(y, m - 1, d + 1, 5));
}

export function wifiExpiry(level: WifiLevel, at: Date = new Date()): Date {
  if (level === "visitor") return nextFarmMidnight(at);
  return new Date(at.getTime() + WIFI_LEVELS[level].days * 86_400_000);
}

/** The router's query parameters, kept small and as plain strings. */
export function wifiContext(params: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (Object.keys(out).length >= 20) break;
    if (!/^[A-Za-z0-9_.-]{1,40}$/.test(k)) continue;
    const val = Array.isArray(v) ? v[0] : v;
    if (typeof val !== "string") continue;
    out[k] = val.slice(0, 300);
  }
  return out;
}

export function parseWifiContext(raw: unknown): Record<string, string> {
  if (typeof raw !== "string" || raw.length > 10_000) return {};
  try {
    const obj = JSON.parse(raw);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? wifiContext(obj) : {};
  } catch {
    return {};
  }
}

// ---------- the daily visitor code ----------

const CODE_KEY = "wifi.code";

/** Today's 4-digit visitor code. A new one is made automatically each day. */
export async function todaysWifiCode(): Promise<string> {
  const today = farmDate();
  const row = await db.setting.findUnique({ where: { key: CODE_KEY } });
  if (row) {
    try {
      const v = JSON.parse(row.value) as { date?: string; code?: string };
      if (v.date === today && v.code) return v.code;
    } catch {}
  }
  return newWifiCode();
}

/** Replace today's code (admin "New code" button, or a new day). */
export async function newWifiCode(): Promise<string> {
  const code = String(randomInt(0, 10_000)).padStart(4, "0");
  const value = JSON.stringify({ date: farmDate(), code });
  await db.setting.upsert({ where: { key: CODE_KEY }, update: { value }, create: { key: CODE_KEY, value } });
  return code;
}

// ---------- rate limit (per process, in memory) ----------

const tries = new Map<string, { n: number; until: number }>();
export function wifiThrottle(key: string, max = 10, windowMs = 10 * 60_000): boolean {
  const now = Date.now();
  const b = tries.get(key);
  if (!b || b.until <= now) {
    tries.set(key, { n: 1, until: now + windowMs });
    return true;
  }
  b.n++;
  return b.n <= max;
}

/**
 * Let the device onto the internet for `seconds`. Returns whether it was
 * released. Not connected to the router yet (see the note at the top).
 */
export async function releaseDevice(_context: Record<string, string>, _seconds: number): Promise<boolean> {
  const mode = process.env.WIFI_RELEASE_MODE || "none";
  if (mode === "none") return false;
  console.warn(`[wifi] Unknown WIFI_RELEASE_MODE "${mode}"; device not released.`);
  return false;
}
