// Run from a checkout root. Never download code or overwrite a consumer automatically.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { version } from '../src/enexia/platform.ts';

const paths = ['src/enexia/foundation.css', 'src/enexia/Design.tsx', 'src/enexia/interaction.ts',
  'scripts/enexia-design-tests.mjs',
  'enexia/governance.mjs', 'enexia/governance.d.mts', 'src/enexia/Governance.tsx',
  'scripts/enexia-governance-tests.mjs',
  'enexia/transport.mjs', 'scripts/enexia-hardening-tests.mjs',
  'src/enexia/sdk.ts', 'src/enexia/Marketplace.tsx',
  'enexia/notifications.mjs', 'enexia/notifications.d.mts', 'src/enexia/Notifications.tsx',
  'enexia/goals.mjs', 'enexia/goals.d.mts', 'src/enexia/Goals.tsx',
  'enexia/analytics.mjs', 'enexia/analytics.d.mts', 'enexia/analytics-server.mjs', 'enexia/analytics.sql',
  'src/enexia/Analytics.tsx', 'src/enexia/analytics.ts', 'src/enexia/analytics.css', 'scripts/enexia-analytics-tests.mjs',
  'enexia/agents.mjs', 'enexia/agents.d.mts', 'enexia/agent-server.mjs', 'scripts/enexia-agent-tests.mjs',
  'src/enexia/ReviewAgent.tsx', 'src/enexia/agent.css',
  'enexia/copilot.mjs', 'enexia/copilot.d.mts', 'enexia/copilot-server.mjs', 'scripts/enexia-copilot-tests.mjs',
  'src/enexia/Copilot.tsx', 'src/enexia/copilot.css',
  'enexia/insights.mjs', 'enexia/insights.d.mts', 'scripts/enexia-insight-tests.mjs',
  'src/enexia/InsightReview.tsx', 'src/enexia/insights.ts', 'src/enexia/insights.css',
  'enexia/entities.mjs', 'enexia/entities.d.mts', 'enexia/entities.sql', 'scripts/enexia-entity-tests.mjs',
  'src/enexia/entities.ts', 'src/enexia/EntityLinks.tsx', 'src/enexia/entities.css',
  'src/enexia/WorkspaceHome.tsx', 'src/enexia/WorkspaceEntry.tsx', 'src/enexia/workspace.ts',
  'scripts/enexia-workspace-tests.mjs', 'src/enexia/AdminConsole.tsx', 'src/enexia/admin.ts', 'src/enexia/admin.css',
  'enexia/administration.mjs', 'enexia/administration.sql', 'scripts/enexia-admin-tests.mjs',
  'src/enexia/discovery.ts', 'src/enexia/Discovery.tsx', 'src/enexia/discovery.css',
  'src/enexia/ActivityCenter.tsx', 'src/enexia/activity.ts', 'src/enexia/activity.css',
  'src/enexia/platform.ts', 'src/enexia/AppSwitcher.tsx', 'src/enexia/switcher.css',
  'scripts/enexia-contract.mjs', 'scripts/enexia-release.mjs', 'scripts/enexia-browser.mjs',
  'enexia/identity.mjs', 'scripts/enexia-idp-fixture.mjs', 'scripts/enexia-identity-tests.mjs',
  'enexia/contracts.mjs', 'enexia/exchange.mjs', 'enexia/openapi.json', 'scripts/enexia-exchange-tests.mjs',
  'enexia/workflows.mjs', 'scripts/enexia-workflow-tests.mjs'];
function fingerprint(root) {
  const files = Object.fromEntries(paths.map(path => {
    const source = readFileSync(new URL(path, root), 'utf8').replaceAll('\r\n', '\n');
    return [path, createHash('sha256').update(source).digest('hex')];
  }));
  return { version, files };
}
export function checkRelease(root) {
  const pinned = JSON.parse(readFileSync(new URL('enexia.lock.json', root), 'utf8'));
  assert.deepEqual(fingerprint(root), pinned, 'Enexia release mismatch');
  return pinned;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const here = new URL('../', import.meta.url);
  const peer = process.argv[2];
  if (peer === '--print-lock') {
    console.log(JSON.stringify(fingerprint(here), null, 2));
  } else {
    const pinned = checkRelease(here);
    if (peer) assert.deepEqual(checkRelease(pathToFileURL(resolve(peer) + '/')), pinned, 'Different Enexia releases');
    console.log('Verified Enexia ' + version + (peer ? ' in both checkouts' : ''));
  }
}
