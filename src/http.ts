// Small JSON helpers shared by the API modules.

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Web Push: P-256 private JWK as JSON (a Worker secret; .dev.vars locally). */
  VAPID_JWK?: string;
  VAPID_SUBJECT?: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  color: string;
  role: 'user' | 'superadmin';
  plan: string;
  approved: boolean;
  tokenHash: string;
}

export function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export const fail = (status: number, code: string, message: string) => json({ error: code, message }, status);

export async function readJson<T>(req: Request, maxBytes = 64 * 1024): Promise<T | null> {
  const text = await req.text();
  if (!text) return {} as T;
  if (text.length > maxBytes) return null;
  try { return JSON.parse(text) as T; } catch { return null; }
}

/** The colours a person can pick for their avatar. */
export const COLORS = ['#FF6B4A', '#4FD1A5', '#8C96FF', '#FFC857', '#FF8FAB', '#5CC8FF', '#B98CFF', '#EEF0FF'];

export function cleanName(v: unknown): string | null {
  const s = String(v ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '').trim();
  return s.length >= 1 && s.length <= 40 ? s : null;
}

/** Random URL-safe code. */
export function randomCode(len = 12): string {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, b => abc[b % abc.length]).join('');
}
