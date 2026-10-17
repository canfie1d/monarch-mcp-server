#!/usr/bin/env node

import type { Request, Response } from 'express';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { createServer } from './server-core.js';
import { StatelessOAuthProvider } from './oauth-provider.js';

const PORT = Number(process.env.PORT) || 8080;
const OAUTH_SIGNING_SECRET = process.env.OAUTH_SIGNING_SECRET;
const OAUTH_PASSPHRASE = process.env.OAUTH_PASSPHRASE;
const PUBLIC_URL = process.env.PUBLIC_URL;

if (!OAUTH_SIGNING_SECRET) {
  console.error('OAUTH_SIGNING_SECRET is not set. Refusing to start (needed to sign/verify OAuth codes and tokens).');
  process.exit(1);
}
if (!OAUTH_PASSPHRASE) {
  console.error('OAUTH_PASSPHRASE is not set. Refusing to start without a passphrase gating the /authorize consent screen.');
  process.exit(1);
}
if (!PUBLIC_URL) {
  console.error('PUBLIC_URL is not set (e.g. https://monarch.example.com). Required for OAuth issuer/resource metadata.');
  process.exit(1);
}

const publicBase = new URL(PUBLIC_URL);
// Issuer must be the origin only (no trailing slash path component).
const issuerUrl = new URL(publicBase.origin);
const mcpEndpoint = new URL('/mcp', publicBase.origin);
const provider = new StatelessOAuthProvider(OAUTH_SIGNING_SECRET, OAUTH_PASSPHRASE);

// Bind all interfaces so the HA host (and its reverse proxy) can reach the
// process. DNS-rebinding protection is skipped in favor of the OAuth
// bearer-token check below.
const app = createMcpExpressApp({ host: '0.0.0.0' });

// The reverse proxy terminates TLS and sets X-Forwarded-For; trust the first
// proxy hop so express-rate-limit on OAuth routes works correctly.
app.set('trust proxy', 1);

// Unauthenticated health check for the host's health checks.
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok' });
});

// Mounts /.well-known/oauth-authorization-server, /.well-known/oauth-protected-resource,
// /register (dynamic client registration), /authorize (passphrase-gated consent
// screen), and /token (code + refresh-token exchange).
app.use(
  mcpAuthRouter({
    provider,
    issuerUrl,
    scopesSupported: ['mcp:tools'],
    resourceServerUrl: mcpEndpoint,
    clientRegistrationOptions: { clientIdGeneration: false },
  })
);

const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(mcpEndpoint);
const requireAuth = requireBearerAuth({ verifier: provider, resourceMetadataUrl });

// Stateless: a fresh Server + transport per request, matching the SDK's
// recommended pattern for single-tenant remote deployments with no need
// to resume/replay sessions across requests.
app.post('/mcp', requireAuth, async (req: Request, res: Response) => {
  try {
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    res.on('close', () => {
      transport.close();
      server.close();
    });
  } catch (error) {
    console.error('Error handling MCP request:', error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      });
    }
  }
});

app.get('/mcp', requireAuth, (_req: Request, res: Response) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed.' },
    id: null,
  });
});

app.delete('/mcp', requireAuth, (_req: Request, res: Response) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed.' },
    id: null,
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Monarch Money MCP HTTP server listening on port ${PORT}`);
  console.log(`OAuth issuer: ${issuerUrl.href}`);
});

process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
