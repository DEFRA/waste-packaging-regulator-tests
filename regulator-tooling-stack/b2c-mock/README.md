# b2c-mock

Stands in for Azure AD B2C, so the regulator frontends can sign in without reaching an Azure B2C tenant. It shows a page to pick a user, then issues RS256-signed ID and access tokens for that user.

Copied from [epr-local-environment's `mocks/B2CMock`](https://github.com/DEFRA/epr-local-environment/tree/e235181be12e19f367b97db56566be8a1e3e3448/mocks/B2CMock). `Program.cs`, `Dockerfile`, `B2CMock.csproj` and `signing-key.pem` are unchanged; `users.json` and `clients.json` are this stack's own.

## Files

| File               | What it is                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `Program.cs`       | The mock: a .NET minimal API on 8443.                                                                                                       |
| `users.json`       | The users on the picker. `userId` becomes the tokens' `oid` and `sub`, which the frontends look up in the Account API stub.                 |
| `clients.json`     | Maps an API scope the frontend asks for onto the access token's `aud`. Neither frontend asks for one here, so every token gets the default. |
| `signing-key.pem`  | The token signing key. Committed and stable so the frontends' cached JWKS stays valid across restarts. Local use only.                      |
| `Dockerfile`, etc. | Builds the image. `compose.yml` builds it on `up`; there's no published image.                                                              |

`users.json` and `clients.json` are mounted into the container, so editing them only needs a restart of `b2c-mock`, not a rebuild.

## How the frontends reach it

The mock serves HTTPS with the stack's certificate from [`../certs/`](../certs/README.md), which covers both `b2c-mock` and `localhost`. It answers on two origins:

- **`https://localhost:8443`** for the browser: the authorize (picker) and logout endpoints.
- **`https://b2c-mock:8443`** for containers: discovery, the token endpoint and the JWKS. This is also the tokens' issuer.

Each frontend derives both its browser and its server-side URLs from one `AZURE_AD_B2C_INSTANCE`, `https://localhost:8443`. To make that work inside the frontend containers, [`../b2c-mock-forwarder/forwarder.mjs`](../b2c-mock-forwarder/forwarder.mjs) runs alongside each frontend and forwards the container's own `localhost:8443` to `b2c-mock:8443`. The frontends trust the stack's root CA through `TRUSTSTORE_EPR_LOCAL_ROOT_CA`; see the comment on their `command` in `compose.yml`.

For **host** `npm run dev` (see `compose.host-npm-dev.yml`), there is no forwarder: the app calls `https://localhost:8443` directly. Set `TRUSTSTORE_EPR_LOCAL_ROOT_CA` to the base64-encoded [`../certs/https/epr-local-root-ca.crt`](../certs/https/epr-local-root-ca.crt) (the frontend repo's `npm run setup:tooling-stack-env` does this). Discovery requests received on `localhost` advertise token and JWKS URLs on `browserOrigin`, not `b2c-mock`.

## Settings

Set in `compose.yml` as `B2CMock__*` environment variables:

| Variable                    | Value here                     | Purpose                                                              |
| --------------------------- | ------------------------------ | -------------------------------------------------------------------- |
| `B2CMock__InternalOrigin`   | `https://b2c-mock:8443`        | Origin for the container-facing endpoints and the issuer.            |
| `B2CMock__BrowserOrigin`    | `https://localhost:8443`       | Origin for the browser-facing endpoints.                             |
| `B2CMock__TenantId`         | as in epr-local-environment    | The `tid` claim and part of the issuer.                              |
| `B2CMock__Policy`           | `B2C_1A_EPR_SignUpSignIn`      | The `tfp` claim.                                                     |
| `B2CMock__AutoSelectUserId` | `$B2CMOCK_AUTO_SELECT_USER_ID` | A `userId` to sign in as without the picker. Empty shows the picker. |

Like Azure B2C, it keeps a single sign-on cookie, so after signing in to one frontend the other signs straight in. Signing out, or a `prompt=login` request, clears it. To switch user, sign out first.

The `TIMESHIFT_DATETIME` handling in `Program.cs` is for epr-local-environment's time-shift profile. Nothing sets it here.
