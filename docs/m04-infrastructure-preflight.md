# M04 — Infrastructure binding preflight (offline)

M03 remains frozen at Atlas `b0abce7a0faa027091c074bf795856f019980bc4` and Memoire `ba21eda1a16a0d1fd19c58cf9f73bb9c81c4f732`. This follow-up branch adds an operator-side tool only; it is not a replacement release candidate and must not be deployed. The original M03 release ZIP remains the immutable input. No provider API calls, deployments, role changes, migrations or secret handling are implemented.

## Usage

Copy `docs/m04-infrastructure-preflight.example.json` to a private local record outside Git. Fill only non-secret operator references and immutable project IDs after separately authorized provisioning and provider-side verification. Never insert passwords, keys, tokens, database URLs, or full logs. The example intentionally fails closed. Record the existing project inventory, confirm it is complete, and exclude all existing non-staging projects. Obtain separate owner provisioning approval before any paid resource creation; this tool is a post-provisioning binding review, not a creation authorizer.

```sh
node scripts/m04-infrastructure-preflight.mjs /path/private-record.json /path/atlas-m03-release-binding.zip
node --test tests/m04-infrastructure-preflight.test.mjs
```

The CLI hashes the supplied original ZIP bytes against the accepted GitHub artifact digest, checks the pinned release pair, explicit disabled controls, distinct project references and preview origins, expected provider regions and issuer origins, stated isolation/protection/role evidence, exclusion inventory, budget ceiling, operator references and recovery objectives. It outputs only status, fixed error codes and authorization NONE. A zero exit code means the supplied record is structurally eligible for Product Owner deployment review; it does **not** establish the truth, authenticity or freshness of evidence, verify provider permissions, prove backups or alert delivery, or permit deployment. Re-archived ZIPs intentionally fail. Operator must verify provider controls independently and sign off on the exact targets. Hosted acceptance, schema initialization, restore cutover and production remain separately authorized operations. No secrets or populated records should be committed.

Existing hosted operations and acceptance runbooks remain authoritative. Only the frozen M03 pair can be deployed after explicit authorization; never use this tooling branch as an application release. Recovery objectives remain unmeasured.
