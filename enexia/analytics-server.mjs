import { goalReply, goalsId } from './goals.mjs';
import { permits } from './administration.mjs';
import { analyticsId, analyticsReport, analyticsRequest, recommendation, reportDigest, summary } from './analytics.mjs';
import { requireValid } from './contracts.mjs';

// Both hosts supply principal-bound readers. Only aggregate projections
// cross this boundary. Every registered source must succeed together.
const readers = Object.freeze({
  atlas: (ctx, query) => ctx.portfolio({ asOf: query.asOf }),
  memoire: (ctx, query) => ctx.policy({ action: 'analytics', ...query }),
});

export async function runAnalytics(input, ctx) {
  const { scope, workspaceId, revision, days, action } = analyticsRequest(input);
  const { rights, organizationId, copilot } = ctx;
  requireValid(ctx.enabled === true && revision === rights?.revision
    && permits(rights, scope === 'team' ? 'teamAnalytics' : 'analytics'));
  if (input.schema === goalsId) {
    requireValid(action !== "checkin" || (['owner','admin','member'].includes(rights.role) && (scope === "personal" || ["owner","admin"].includes(rights.role))));
    await ctx.portfolio({ asOf: new Date().toISOString().slice(0, 10) });
    await ctx.check();
    const rows = goalReply(input, await ctx.policy(input));
    await ctx.check();
    return rows;
  }
  const canBrief = scope === 'personal' && copilot.capability(organizationId, rights).copilot === 'groq';
  requireValid(action === 'report' || canBrief);
  const snapshot = async () => {
    const query = { asOf: new Date().toISOString().slice(0, 10), workspaceId, revision, days, scope };
    const values = await Promise.all(Object.entries(readers).map(async ([name, read]) =>
      [name, await read(ctx, query)]));
    const report = analyticsReport(input, {
      schema: analyticsId, ...query, ...Object.fromEntries(values), canBrief,
    });
    await ctx.check();
    return report;
  };
  const report = await snapshot();
  if (action === 'report') return report;
  requireValid(await reportDigest(report) === input.digest);
  requireValid(await ctx.policy({ action: 'reserve', revision }) === true);
  const advice = recommendation(await copilot.advise(organizationId, rights, summary(report)));
  requireValid(await reportDigest(await snapshot()) === input.digest);
  return { schema: analyticsId, digest: input.digest, advice };
}
