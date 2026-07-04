import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Minimal stateless signed-token helper (HMAC-SHA256, base64url encoded).
 * Used to make the OAuth provider fully stateless: client registrations,
 * authorization codes, access tokens, and refresh tokens are all
 * self-describing signed blobs rather than server-side storage, so the
 * server survives restarts/redeploys without a database.
 *
 * Not a JWT — deliberately simpler, since we don't need standard claims or
 * interop with other JWT consumers, just tamper-evidence + an expiry we
 * check ourselves.
 */

function b64urlEncode(buf: Buffer): string {
  return buf.toString('base64url');
}

export function sign(secret: string, payload: unknown): string {
  const body = b64urlEncode(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = b64urlEncode(createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verify<T = unknown>(secret: string, token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = b64urlEncode(createHmac('sha256', secret).update(body).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}
