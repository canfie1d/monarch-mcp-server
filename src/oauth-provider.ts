import type { Response } from 'express';
import type { OAuthServerProvider, AuthorizationParams } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { InvalidGrantError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { sign, verify } from './signing.js';

const CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const ACCESS_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const REFRESH_TOKEN_TTL_SECONDS = 180 * 24 * 60 * 60; // 180 days

type StoredClient = Omit<OAuthClientInformationFull, 'client_id'>;

interface ClientPayload {
  client: StoredClient;
}

interface CodePayload {
  type: 'code';
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: string[];
  resource?: string;
  exp: number;
}

interface TokenPayload {
  type: 'access' | 'refresh';
  clientId: string;
  scopes: string[];
  resource?: string;
  exp: number;
}

/**
 * Fully stateless OAuthRegisteredClientsStore: the client_id itself is a
 * signed blob encoding the client's registered metadata, so there's nothing
 * to persist across requests or restarts.
 *
 * Always registers clients as public (PKCE-only, no client_secret) — this
 * server has exactly one real user, so a bearer client_secret would just be
 * another value to leak for no real security benefit. The passphrase gate
 * in StatelessOAuthProvider.authorize() is the actual access control.
 */
export class StatelessClientsStore implements OAuthRegisteredClientsStore {
  constructor(private readonly secret: string) {}

  async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    const decoded = verify<ClientPayload>(this.secret, clientId);
    if (!decoded) return undefined;
    return { ...decoded.client, client_id: clientId };
  }

  async registerClient(
    client: Omit<OAuthClientInformationFull, 'client_id' | 'client_id_issued_at'>
  ): Promise<OAuthClientInformationFull> {
    const { client_secret: _droppedSecret, client_secret_expires_at: _droppedExpiry, ...rest } = client as any;
    const client_id_issued_at = Math.floor(Date.now() / 1000);
    const normalized: StoredClient = {
      ...rest,
      token_endpoint_auth_method: 'none',
      client_id_issued_at,
    };
    const client_id = sign(this.secret, { client: normalized } satisfies ClientPayload);
    return { ...normalized, client_id };
  }
}

/**
 * Single-user, stateless OAuth 2.1 authorization server for this MCP
 * deployment. Access control is a passphrase entered once per client at the
 * /authorize step (rendered as a simple HTML form) — everything issued after
 * that (codes, access tokens, refresh tokens) is a signed, self-verifying
 * token, so there's no database and no in-memory store to lose on restart.
 *
 * Rotating OAUTH_SIGNING_SECRET invalidates every outstanding code/token at
 * once — that's the "revoke everything" lever if it's ever needed.
 */
export class StatelessOAuthProvider implements OAuthServerProvider {
  clientsStore: StatelessClientsStore;

  constructor(
    private readonly secret: string,
    private readonly passphrase: string
  ) {
    this.clientsStore = new StatelessClientsStore(secret);
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    const req: any = (res as any).req;
    const isPost = req?.method === 'POST';
    const submitted: string | undefined = isPost ? req.body?.passphrase : undefined;

    if (isPost && submitted !== undefined) {
      if (submitted === this.passphrase) {
        const codePayload: CodePayload = {
          type: 'code',
          clientId: client.client_id,
          redirectUri: params.redirectUri,
          codeChallenge: params.codeChallenge,
          scopes: params.scopes || [],
          resource: params.resource?.toString(),
          exp: Date.now() + CODE_TTL_MS,
        };
        const code = sign(this.secret, codePayload);
        const target = new URL(params.redirectUri);
        target.searchParams.set('code', code);
        if (params.state !== undefined) target.searchParams.set('state', params.state);
        res.redirect(target.toString());
        return;
      }
      this.renderConsentPage(res, client, params, 'Incorrect passphrase. Try again.');
      return;
    }

    this.renderConsentPage(res, client, params);
  }

  private renderConsentPage(
    res: Response,
    client: OAuthClientInformationFull,
    params: AuthorizationParams,
    errorMessage?: string
  ): void {
    const req: any = (res as any).req;
    const action = (req?.originalUrl || '/authorize').split('?')[0];
    const hidden = (name: string, value?: string) =>
      value !== undefined ? `<input type="hidden" name="${name}" value="${escapeHtml(value)}">` : '';

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Authorize access</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 420px; margin: 15vh auto 0; padding: 0 20px; color: #1a1a1a; }
  h1 { font-size: 18px; line-height: 1.4; }
  p { color: #555; font-size: 14px; }
  input[type=password] { width: 100%; padding: 10px; margin: 12px 0; box-sizing: border-box; font-size: 15px; border: 1px solid #ccc; border-radius: 6px; }
  button { padding: 10px 20px; font-size: 15px; cursor: pointer; border: none; border-radius: 6px; background: #1a1a1a; color: white; }
  .error { color: #b00020; font-size: 13px; }
</style>
</head>
<body>
  <h1>${escapeHtml(client.client_name || 'An application')} wants access to your Monarch Money data</h1>
  <p>Enter the passphrase to allow this connection. It can read and, depending on the tools it calls, modify your Monarch Money accounts, transactions, and budgets.</p>
  ${errorMessage ? `<p class="error">${escapeHtml(errorMessage)}</p>` : ''}
  <form method="POST" action="${escapeHtml(action)}">
    ${hidden('client_id', client.client_id)}
    ${hidden('redirect_uri', params.redirectUri)}
    ${hidden('response_type', 'code')}
    ${hidden('code_challenge', params.codeChallenge)}
    ${hidden('code_challenge_method', 'S256')}
    ${params.scopes?.length ? hidden('scope', params.scopes.join(' ')) : ''}
    ${params.state !== undefined ? hidden('state', params.state) : ''}
    ${params.resource !== undefined ? hidden('resource', params.resource.toString()) : ''}
    <input type="password" name="passphrase" placeholder="Passphrase" autofocus required>
    <button type="submit">Authorize</button>
  </form>
</body>
</html>`;
    res.status(200).type('html').send(html);
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, authorizationCode: string): Promise<string> {
    const decoded = this.decodeCode(authorizationCode, client.client_id);
    return decoded.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    redirectUri?: string,
    resource?: URL
  ): Promise<OAuthTokens> {
    const decoded = this.decodeCode(authorizationCode, client.client_id);
    if (redirectUri && decoded.redirectUri !== redirectUri) {
      throw new InvalidGrantError('redirect_uri does not match the one used to obtain this code');
    }
    return this.issueTokens(client.client_id, decoded.scopes, resource?.toString() ?? decoded.resource);
  }

  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    refreshToken: string,
    scopes?: string[],
    resource?: URL
  ): Promise<OAuthTokens> {
    const decoded = verify<TokenPayload>(this.secret, refreshToken);
    if (!decoded || decoded.type !== 'refresh' || decoded.exp < Date.now() || decoded.clientId !== client.client_id) {
      throw new InvalidGrantError('Invalid or expired refresh token');
    }
    return this.issueTokens(
      client.client_id,
      scopes && scopes.length ? scopes : decoded.scopes,
      resource?.toString() ?? decoded.resource,
      refreshToken
    );
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const decoded = verify<TokenPayload>(this.secret, token);
    if (!decoded || decoded.type !== 'access' || decoded.exp < Date.now()) {
      throw new InvalidGrantError('Invalid or expired access token');
    }
    return {
      token,
      clientId: decoded.clientId,
      scopes: decoded.scopes,
      expiresAt: Math.floor(decoded.exp / 1000),
      resource: decoded.resource ? new URL(decoded.resource) : undefined,
    };
  }

  private decodeCode(authorizationCode: string, expectedClientId: string): CodePayload {
    const decoded = verify<CodePayload>(this.secret, authorizationCode);
    if (!decoded || decoded.type !== 'code' || decoded.exp < Date.now() || decoded.clientId !== expectedClientId) {
      throw new InvalidGrantError('Invalid or expired authorization code');
    }
    return decoded;
  }

  private issueTokens(clientId: string, scopes: string[], resource?: string, existingRefreshToken?: string): OAuthTokens {
    const now = Date.now();
    const accessPayload: TokenPayload = {
      type: 'access',
      clientId,
      scopes,
      resource,
      exp: now + ACCESS_TOKEN_TTL_SECONDS * 1000,
    };
    const access_token = sign(this.secret, accessPayload);
    const refresh_token =
      existingRefreshToken ??
      sign(this.secret, {
        type: 'refresh',
        clientId,
        scopes,
        resource,
        exp: now + REFRESH_TOKEN_TTL_SECONDS * 1000,
      } satisfies TokenPayload);

    return {
      access_token,
      refresh_token,
      token_type: 'bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      scope: scopes.join(' '),
    };
  }
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
