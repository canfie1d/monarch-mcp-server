// Mint a fresh Monarch API token via headless REST login (email/password + TOTP MFA).
// Monarch's GraphQL login mutation 401s; the working path is POST /auth/login/.
// Prints ONLY the token to stdout on success.
// Requires env: MONARCH_EMAIL, MONARCH_PASSWORD, MONARCH_MFA_SECRET.
import { authenticator } from 'otplib';

const email = process.env.MONARCH_EMAIL;
const password = process.env.MONARCH_PASSWORD;
let mfa = (process.env.MONARCH_MFA_SECRET || '').replace(/[\s-]/g, '').toUpperCase();

if (!email || !password) {
  console.error('Missing MONARCH_EMAIL / MONARCH_PASSWORD in environment (.env.local).');
  process.exit(2);
}

const LOGIN_URL = 'https://api.monarch.com/auth/login/';
// Stable device id so Monarch does not treat every rotation as a brand-new device.
const DEVICE_UUID = process.env.MONARCH_DEVICE_UUID || 'cowork-rotate-3f9a1c72-0b44-4a55-9e21-monarchmcp';

function headers() {
  return {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Client-Platform': 'web',
    'Origin': 'https://app.monarch.com',
    'Referer': 'https://app.monarch.com/',
    'User-Agent': 'Mozilla/5.0',
    'device-uuid': DEVICE_UUID,
  };
}

async function attempt(withTotp) {
  const body = {
    username: email,
    password,
    trusted_device: true,
    supports_mfa: true,
    device_uuid: DEVICE_UUID,
  };
  if (withTotp && mfa) body.totp = authenticator.generate(mfa);
  const r = await fetch(LOGIN_URL, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  let j = {};
  const text = await r.text();
  try { j = JSON.parse(text); } catch {}
  return { status: r.status, token: j.token, detail: j.detail || j.error_code || text.slice(0, 160) };
}

try {
  let res = await attempt(true);
  if (!res.token) {
    // brief retry across the TOTP window boundary in case of a period edge
    if (mfa && /code/i.test(res.detail || '')) {
      await new Promise(r => setTimeout(r, 2000));
      res = await attempt(true);
    }
  }
  if (res.token) {
    process.stdout.write(res.token);
  } else {
    console.error(`Login failed (status ${res.status}): ${res.detail}`);
    process.exit(1);
  }
} catch (err) {
  console.error('Monarch login request error:', err?.message || err);
  process.exit(1);
}
