import { permits } from './administration.mjs';
import { agentRequest, agentReply, planSources, reviewAgent } from './agents.mjs';
import { exact, inspection, requireValid, validateInput } from './contracts.mjs';
import { fingerprint, reviewFor } from './copilot.mjs';
import { insightReply } from './insights.mjs';

// Server adapters bind every reader to the same principal, private route and
// workspace. New workflows must register their own planner and issuer action.
const registry = Object.freeze({
  [reviewAgent]: Object.freeze({ validate: agentRequest, plan: planSources, reply: agentReply }),
});

export async function runAgent(input, { rights, enabled, load, inspect, check, issue }) {
  requireValid(typeof input?.schema === 'string' && Object.hasOwn(registry, input.schema)
    && enabled === true && permits(rights, 'agents') && Number.isSafeInteger(rights.revision) && rights.revision > 0);
  const workflow = registry[input.schema];
  workflow.validate(input);
  let pins;
  const report = insightReply(reviewFor(input), await load(value => { pins = value; }));
  requireValid(await fingerprint(report) === input.digest && Array.isArray(pins)
    && pins.length === report.sources.length && pins[0].assetId === input.document.id);
  for (const [i, pin] of pins.entries()) {
    exact(pin, ['assetId', 'version']);
    validateInput('resolve', pin);
    requireValid(pin.version === report.sources[i].version);
  }
  const sources = input.records ? workflow.plan(report, input) : [];
  if (input.records) {
    requireValid(sources.length > 0);
    await Promise.all(sources.map(async source => {
      const result = await inspect(pins[source]);
      inspection(result, pins[source]);
      requireValid(result.status === 'current' && result.reviewDate === report.sources[source].reviewDate);
    }));
  }
  await check();
  const result = await issue({ action: 'agent', revision: rights.revision, request: input, pins, sources });
  return workflow.reply(input, report, result);
}
