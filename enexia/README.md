# Organization sign-in for staging

Both hosts independently start the [Supabase SAML flow](https://supabase.com/docs/guides/auth/enterprise-sso/auth-sso-saml).
The identity provider can reuse its own browser session. A second factor or
fresh login may still be required. App switching sends no credential. Each
app asks Auth for a distinct PKCE grant, calls the configured issuer's user
endpoint and checks the SAML provider in the verified authentication methods.
A five-minute HttpOnly transaction cookie binds the verifier to the issuer,
host, app, callback, organization and provider. Each code is redeemed once by
Auth. A second sign-in started in the same browser on the same host replaces
the pending transaction.

## Directory

Use the same dedicated staging Auth project and identity provider for both
hosts. Configure each server separately. Only choose names and directory IDs
that may be visible on the public sign-in screen. The following IDs are fictional.

```json
[
  {
    "id": "50000000-0000-4000-8000-000000000001",
    "name": "Example Lab",
    "providerId": "60000000-0000-4000-8000-000000000002",
    "apps": ["memoire", "atlas"],
    "localId": "70000000-0000-4000-8000-000000000003"
  }
]
```

Keep the Enexia organization ID and provider UUID identical across hosts.
Set localId to the existing organization UUID in each app, or omit it if
it matches id. Each provider and each local organization maps to one entry.
The subject key is the exact Supabase origin, a hash sign and the Auth user UUID.
Do not match accounts by display name or email. First-time SAML use can create
a Supabase Auth identity. Neither app creates a membership during sign-in.

## Enable only in an isolated staging environment

1. Configure a SAML provider in staging Auth. Allowlist the exact HTTPS returns
   below without wildcards. Use the same issuer in both apps. Restrict sign-in
   and row access at the issuer and database. Test the issuer's own session,
   MFA and logout policy separately.
2. Set server-only ENEXIA_APP_ORIGIN to each HTTPS origin without a trailing
   slash and ENEXIA_ORGANIZATIONS to the directory JSON. Generate a separate
   random ENEXIA_SSO_SECRET for each host using 32 random bytes encoded as
   unpadded base64url. Keep secrets out of frontend variables and logs.
3. For Memoire, use VERCEL_ENV=preview and the existing dedicated
   memoire-staging Vercel hostname. MEMOIRE_STAGING_PROJECT_REF, SUPABASE_URL,
   VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must pass existing isolation
   checks. If set, MEMOIRE_STAGING_APP_ORIGIN must match. Allowlist
   /enexia/callback at that origin. Require an existing organization_memberships
   row with the login user's UUID, mapped org_id and assigned role, readable by
   that user under RLS. The exchange uses the caller token. Native workspaces
   and their owner checks remain independent of the login identity.
4. For Atlas, use ATLAS_ENVIRONMENT=staging with the existing isolated database,
   ATLAS_SUPABASE_URL and ATLAS_SUPABASE_ANON_KEY. Allowlist /api/enexia/callback
   at the Atlas origin. Bind the exact subject to an existing person and
   provision a human workspace membership in the mapped organization. Atlas
   drops Auth tokens after minting an opaque session capped by access-token
   expiry and eight hours. It checks current membership for every request.
5. Enable ENEXIA_SSO_ENABLED=true on each configured host. Atlas then requires
   SSO for people. Machine consumers retain their existing authorized service
   keys. Memoire offers SSO alongside native login. It checks membership at
   sign-in. Its existing Supabase refresh, workspace authorization and RLS
   policies govern subsequent use. Recheck those policies before enabling
   real users. Neither this flag nor client-side routing is a database policy.

## Verify or roll back

Run npm test in both apps and npm run enexia:check -- ../atlas from Memoire.
The offline provider double simulates prompt reuse and independent grants.
Atlas also exercises database-backed sessions and organization isolation.
For a hosted rehearsal use synthetic tenants. Sign in at Memoire and then
Atlas in the same browser. Verify the subject and mapped organization, unique
app sessions, denied second-organization access, expired codes, logout and
membership removal. Record outcomes without any URLs containing codes or tokens.

Set ENEXIA_SSO_ENABLED=false to stop new exchanges. Atlas rejects its scoped
cookies when disabled. Sign out and revoke outstanding sessions separately,
including existing Supabase sessions if required. Logout is local to each app.
Provider-wide sign-out and live provider provisioning are outside this change.

## Add another app

Activate its registry entry and add it to the identity allowlist together.
Add its dedicated callback and independent server secret. Supply a host
adapter that checks local membership before session creation, reauthorizes
each resource and never forwards another app's token. Add test coverage for
cross-app transaction rejection, workspace separation and revocation.
Update the shared lock as described in the root ENEXIA.md.
