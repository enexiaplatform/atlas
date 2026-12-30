import { insightRequest, insightReply, insightSchema, type Report } from '../../enexia/insights.mjs';
import { copilotReply, copilotRequest, copilotSchema, fingerprint, type Prompt } from '../../enexia/copilot.mjs';
import { agentReply, agentRequest, reviewAgent, type AgentAction } from '../../enexia/agents.mjs';
import type { LinkScope } from './entities';

function reference({ workspaceId, assetId, version }: LinkScope) {
  return insightRequest({ schema: insightSchema, workspaceId,
    document: { app: 'atlas', kind: 'document', id: assetId, version } });
}

async function post({ host, token }: LinkScope, path: 'insights' | 'copilot' | 'agents', request: unknown,
  signal: AbortSignal, send: typeof fetch) {
  signal.throwIfAborted();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (host === 'memoire') {
    if (!token) throw Error('Login required');
    headers.set('authorization', 'Bearer ' + token);
    headers.set('x-memoire-data-workspace', 'default');
  } else if (host !== 'atlas') throw Error('Unknown host');
  const url = host === 'atlas' ? '/api/enexia/' + path : '/api/commercial?resource=enexia-' + path;
  const response = await send(url, {
    method: 'POST', credentials: host === 'atlas' ? 'same-origin' : 'omit',
    headers, cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin',
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]), body: JSON.stringify(request),
  });
  if (!response.ok) throw Error('Review unavailable');
  const data: unknown = await response.json();
  signal.throwIfAborted();
  return data;
}

export async function loadInsights(scope: LinkScope, signal: AbortSignal, send = fetch) {
  const request = reference(scope);
  return insightReply(request, await post(scope, 'insights', request, signal, send));
}

export async function askCopilot(scope: LinkScope, report: Report, prompt: Prompt, signal: AbortSignal, send = fetch) {
  const anchor = reference(scope);
  insightReply(anchor, report);
  const request = copilotRequest({ ...anchor, ...prompt, schema: copilotSchema, digest: await fingerprint(report) });
  const answer = await copilotReply(request, report, await post(scope, 'copilot', request, signal, send));
  signal.throwIfAborted();
  return answer;
}

export async function reviewWorkflow(scope: LinkScope, report: Report, action: AgentAction, signal: AbortSignal, send = fetch) {
  const anchor = reference(scope);
  insightReply(anchor, report);
  const input = agentRequest({ ...anchor, ...action, schema: reviewAgent, digest: await fingerprint(report) });
  const receipt = await agentReply(input, report, await post(scope, 'agents', input, signal, send));
  signal.throwIfAborted();
  return receipt.run;
}
