# Memoire M03 dependency triage

## Release candidate disposition

The dependency remediation commit 0c789cbb81d1fbb4f0cf7d12e3767c250f99681d addresses the original 11 affected package rows. A fresh release-candidate audit identified additional React Router and cross-spawn findings. The final receiver candidate ba21eda1a16a0d1fd19c58cf9f73bb9c81c4f732 refreshes the lockfile to React Router and React Router DOM 7.18.7 and cross-spawn 7.1.2 within their existing package ranges. Full and runtime audits report zero findings. [React Router SSR](https://github.com/advisories/GHSA-2rq8-3rm6-2w8f) · [React Router deserializer](https://github.com/advisories/GHSA-qhgm-jj2j-75wj) · [cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)

## Original audit inventory

Observed 2026-11-30 on receiver head f51e469e1014d4d7836ea88c8308f95d0a981529. Full npm audit exited 1 with 11 affected package rows (eight moderate, three high). There are ten distinct upstream advisories. npm rolls their severity up through dependents and groups six Vite advisories under one package row. Runtime-only npm audit exited 0. Atlas full audit also returned zero. Sources are the npm audit JSON, npm ls --all and the GitHub advisory records linked below. These are static exposure assessments. No incident evidence was observed and CI success alone does not measure exposure.

| Affected npm audit row | Installed | Exposure and disposition |
|---|---|---|
| vite (high) | 8.3.1 | Six development-server findings below. Upgrade within Vite 8 to a vetted release at or above 8.3.3. Compile and serve built assets in staging. Keep development servers on loopback. |
| source-map-js (high) | 1.2.1 | PostCSS build dependency. Availability impact applies when untrusted indexed source maps enter parsing. No request-path use identified in the runtime audit. Refresh the lock to 1.2.2 or later within the parent range and check CSS output and maps. [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) |
| zod (high) | 4.3.6 | eslint-plugin-react-hooks and zod-validation-error. Oversized collections can exhaust memory when validated. Here lint inputs come from repository tooling, with no customer payload path identified. Refresh to 4.6.6 or later within the compatible range, then verify both parent packages and lint. [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) |
| postcss-selector-parser (moderate) | 6.1.4 | Tailwind and postcss-nested parse CSS during builds. An untrusted selector can consume CPU if admitted through branch source or a build input. Use patched 6.1.5+ within major 6. Compare generated CSS and responsive renders. [GHSA-rj75-hqrm-r3gf](https://github.com/advisories/GHSA-rj75-hqrm-r3gf) |
| minimatch (moderate) | 10.2.5 under typescript-estree | Lint-time availability risk when untrusted glob inputs enter affected parsing. Patched 11.0.1 is a major change for this node. Update the parent TypeScript ESLint family together. Registry metadata for 8.74.0 declares the patched line. Existing ESLint minimatch 3.1.5 is outside this advisory range. [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) |
| @typescript-eslint/typescript-estree (moderate) | 8.58.2 | Direct transitive parent of the affected minimatch. Same lint exposure and aligned upgrade. |
| @typescript-eslint/parser (moderate) | 8.58.2 | Inherits typescript-estree finding. Test project parsing when upgrading the family. |
| @typescript-eslint/utils (moderate) | 8.58.2 | Inherits typescript-estree finding. Verify lint rules and TypeScript compatibility. |
| @typescript-eslint/type-utils (moderate) | 8.58.2 | Inherits typescript-estree and utils findings. Verify typed rules. |
| @typescript-eslint/eslint-plugin (moderate) | 8.58.2 | Inherits type-utils and utils findings. Verify lint and rule behavior. |
| typescript-eslint (moderate) | 8.58.2 | Direct root and wrapper for the affected family. Evaluate 8.74.0 against the current ESLint, TypeScript and Node versions and confirm a single compatible resolution. |

| Vite advisory | Trigger condition and observed CI exposure |
|---|---|
| [GHSA-698v-4r3x-3vcv](https://github.com/advisories/GHSA-698v-4r3x-3vcv) | Windows development editor launch path, with command execution impact. Hosted CI uses Linux and build mode. Windows local development is the priority exposure. |
| [GHSA-r825-w8mm-5pxw](https://github.com/advisories/GHSA-r825-w8mm-5pxw) | Requires the development editor launch path and affected editor argument interpretation. Build CI does not open an editor. |
| [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm) | Windows development editor launch path, with command execution impact. Applies to local development where the server and handler are reachable. |
| [GHSA-9jrq-w75r-8gcw](https://github.com/advisories/GHSA-9jrq-w75r-8gcw) | Requires affected development middleware and cross-origin browser interaction. No hosted build route identified. |
| [GHSA-rq7h-c2jc-7f22](https://github.com/advisories/GHSA-rq7h-c2jc-7f22) | Non-Windows development server file disclosure under the advisory conditions. Linux build CI does not serve a network-exposed Vite development instance. |
| [GHSA-vfpm-58rq-9qcg](https://github.com/advisories/GHSA-vfpm-58rq-9qcg) | Development server WebAssembly handling can disclose file bytes. Keep developer servers isolated until patched. |

## CI and follow-up

Both repositories report read-only default workflow permissions. Memoire CI runs npm ci, lint and build on GitHub-hosted Linux, and the Atlas paired job installs the pinned Memoire tree. PR-controlled CSS, TypeScript, glob configuration and build scripts are inputs. Treat this as runner-level risk even with a clean runtime audit. Keep privileged workflows and staging secrets out of PR jobs. Use scoped runner permissions, timeouts and ephemeral workers. Keep the credential-bearing digest workflow separate from tests. Ensure host builds consume reviewed commits with build credentials reduced to the minimum, and keep runtime credentials in the deployment environment.

Disposition for all entries is documented and open for a scoped dependency follow-up. Fix high rows first, then remaining moderate rows. Use a separate branch, review package-lock changes, build/typecheck/lint/test, run the full Memoire check and paired Atlas interop, rerun both audit modes and inspect installed paths. Validate local Windows development on the patched Vite line. Avoid npm audit fix --force. This closure leaves dependencies unchanged because the request is triage and staging preparation, and the minimatch path requires a coordinated parent upgrade.
