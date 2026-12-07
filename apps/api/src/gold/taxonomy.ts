import { HttpError, type AppContext } from "../context.js";

export const categories = (ctx: AppContext) => ctx.scenarios.gold.taxonomy;

export function labels(ctx: AppContext, categoryId: string, scenarioId: string) {
  const cat = categories(ctx).find((c) => c.id === categoryId);
  const sc = cat?.scenarios.find((s) => s.id === scenarioId);
  return { categoryLabel: cat?.label ?? categoryId, scenarioLabel: sc?.label ?? scenarioId };
}

/** 400 unless the scenario belongs to the category and every team is a known team. */
export function validateScope(ctx: AppContext, categoryId: string, scenarioId: string, teamScope: string[]) {
  const cat = categories(ctx).find((c) => c.id === categoryId);
  if (!cat) throw new HttpError(400, `Unknown category ${categoryId}`);
  if (!cat.scenarios.some((s) => s.id === scenarioId)) throw new HttpError(400, `Unknown scenario ${scenarioId} in ${cat.label}`);
  for (const t of teamScope) if (!ctx.scenarios.gold.teams.includes(t)) throw new HttpError(400, `Unknown team ${t}`);
}

export function scenarioByIntent(ctx: AppContext, intent: string) {
  for (const c of categories(ctx)) for (const s of c.scenarios) if (s.intents.includes(intent)) return { category: c, scenario: s };
  return null;
}

export function scenarioByTicketCategory(ctx: AppContext, ticketCategory: string) {
  for (const c of categories(ctx)) for (const s of c.scenarios) if (s.ticketCategories.includes(ticketCategory)) return { category: c, scenario: s };
  return null;
}
