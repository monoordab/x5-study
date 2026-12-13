import { Env } from './http';

const ITERATIONS = 100_000;
const encoder = new TextEncoder();
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));

async function derive(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function actionPasswordConfigured(env: Env) {
  const row = await env.DB.prepare('SELECT 1 AS configured FROM security_settings WHERE id = 1').first();
  return Boolean(row);
}

export async function verifyActionPassword(env: Env, password: unknown) {
  if (typeof password !== 'string' || password.length > 200) return false;
  const row = await env.DB.prepare('SELECT action_password_hash, action_password_salt, iterations FROM security_settings WHERE id = 1')
    .first<{ action_password_hash: string; action_password_salt: string; iterations: number }>();
  if (!row) return false;
  const actual = await derive(password, decode(row.action_password_salt), row.iterations);
  const expected = decode(row.action_password_hash);
  let difference = actual.length ^ expected.length;
  for (let i = 0; i < Math.max(actual.length, expected.length); i++) difference |= (actual[i] || 0) ^ (expected[i] || 0);
  return difference === 0;
}

export async function setActionPassword(env: Env, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  await env.DB.prepare(`INSERT INTO security_settings (id, action_password_hash, action_password_salt, iterations, updated_at)
    VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET action_password_hash=excluded.action_password_hash,
    action_password_salt=excluded.action_password_salt, iterations=excluded.iterations, updated_at=excluded.updated_at`)
    .bind(encode(hash), encode(salt), ITERATIONS, Date.now()).run();
}
