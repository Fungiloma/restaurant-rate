import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { App } from './index.ts';

const SESSION = '__Host-session';
const FLOW = '__Host-oauth';
const DAY = 86_400_000;
const SESSION_MS = 180 * DAY;

type C = Context<App>;
export interface User { id: string; email: string; name: string }

const b64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
export const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (s: string) => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

/** Solo rutas internas: evita redirecciones abiertas. */
const safePath = (c: C, path = '/') => {
  const { origin } = new URL(c.req.url);
  const url = URL.canParse(path, origin) ? new URL(path, origin) : null;
  return url?.origin === origin ? url.href : '/';
};

const cookie = { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' } as const;

export async function currentUser(c: C): Promise<User | null> {
  const token = getCookie(c, SESSION);
  if (!token) return null;
  const hash = await sha256(token), now = Date.now();
  const row = await c.env.DB.prepare('SELECT u.id, u.email, u.name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(hash, now).first<User & { expires_at: number }>();
  if (!row) return null;
  const { expires_at, ...user } = row;
  // Se renueva con el uso, una vez al día como mucho: caduca a los 180 días sin entrar.
  if (c.req.method === 'GET' && expires_at < now + SESSION_MS - DAY) {
    await c.env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now + SESSION_MS, hash).run();
    setCookie(c, SESSION, token, { ...cookie, maxAge: SESSION_MS / 1000 });
  }
  return user;
}

async function signIn(c: C, sub: string, email: string, name: string) {
  const now = Date.now();
  await c.env.DB.prepare('INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email')
    .bind(crypto.randomUUID(), sub, email, name.slice(0, 80), now).run();
  const token = randomToken();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) SELECT ?, id, ? FROM users WHERE google_sub = ?').bind(await sha256(token), now + SESSION_MS, sub),
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
  ]);
  setCookie(c, SESSION, token, { ...cookie, maxAge: SESSION_MS / 1000 });
}

export async function signOut(c: C) {
  const token = getCookie(c, SESSION);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  deleteCookie(c, SESSION, cookie);
}

export async function startGoogle(c: C) {
  if (!c.env.GOOGLE_CLIENT_ID) return c.redirect('/?error=login');
  const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), back: safePath(c, c.req.query('return')) };
  setCookie(c, FLOW, encodeURIComponent(JSON.stringify(flow)), { ...cookie, maxAge: 600 });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID, redirect_uri: new URL('/auth/callback', c.req.url).href, response_type: 'code', scope: 'openid email profile',
    state: flow.state, nonce: flow.nonce, code_challenge: await sha256(flow.verifier), code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  return c.redirect(url.href);
}

export async function finishGoogle(c: C) {
  const raw = getCookie(c, FLOW);
  deleteCookie(c, FLOW, cookie);
  const code = c.req.query('code');
  if (!raw || !code) return c.redirect('/?error=login');
  const flow = JSON.parse(decodeURIComponent(raw)) as { state: string; nonce: string; verifier: string; back: string };
  if (flow.state !== c.req.query('state')) return c.redirect('/?error=login');

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code, client_id: c.env.GOOGLE_CLIENT_ID!, client_secret: c.env.GOOGLE_CLIENT_SECRET!, code_verifier: flow.verifier,
      redirect_uri: new URL('/auth/callback', c.req.url).href, grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) return c.redirect('/?error=login');
  // El id_token llega directamente de Google por TLS, así que basta con validar sus claims (OIDC Core 3.1.3.7).
  const { id_token } = await res.json<{ id_token: string }>();
  const payload = id_token.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/');
  const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), (x) => x.charCodeAt(0)))) as Record<string, any>;
  const valid = ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) && claims.aud === c.env.GOOGLE_CLIENT_ID
    && claims.exp * 1000 > Date.now() && claims.nonce === flow.nonce && claims.email_verified === true;
  if (!valid) return c.redirect('/?error=login');
  await signIn(c, claims.sub, claims.email, claims.given_name || claims.name || claims.email);
  return c.redirect(safePath(c, flow.back));
}

/** Acceso de desarrollo: exige la variable DEV_LOGIN y que el host sea local. */
export const devLoginEnabled = (c: C) => c.env.DEV_LOGIN === '1' && ['localhost', '127.0.0.1'].includes(new URL(c.req.url).hostname);
export async function devLogin(c: C) {
  if (!devLoginEnabled(c)) return c.notFound();
  const name = (c.req.query('name') || 'Prueba').slice(0, 40);
  await signIn(c, `dev:${name}`, `${encodeURIComponent(name.toLowerCase())}@example.com`, name);
  return c.redirect(safePath(c, c.req.query('return')));
}
