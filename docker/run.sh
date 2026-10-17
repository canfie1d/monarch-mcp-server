#!/bin/sh
# Home Assistant writes add-on options to /data/options.json. Local and CI
# runs have no such file and keep the environment they were given.
set -eu

if [ -f /data/options.json ]; then
  eval "$(node --input-type=commonjs -e '
    const fs = require("fs");
    const options = JSON.parse(fs.readFileSync("/data/options.json", "utf8"));
    const map = {
      oauth_signing_secret: "OAUTH_SIGNING_SECRET",
      oauth_passphrase: "OAUTH_PASSPHRASE",
      public_url: "PUBLIC_URL",
      monarch_session_id: "MONARCH_SESSION_ID",
      monarch_csrf_token: "MONARCH_CSRF_TOKEN",
      monarch_token: "MONARCH_TOKEN",
      monarch_email: "MONARCH_EMAIL",
      monarch_password: "MONARCH_PASSWORD",
      monarch_mfa_secret: "MONARCH_MFA_SECRET",
    };
    for (const [key, name] of Object.entries(map)) {
      const value = options[key];
      if (typeof value === "string" && value.length > 0) {
        process.stdout.write("export " + name + "=" + JSON.stringify(value) + "\n");
      }
    }
  ')"
fi

exec node dist/http-server.js
