import type { FastifyInstance } from "fastify";
import { schema } from "@dairis/db";
import { ApprovalConflict, ApproveRecommendation, ApproveRecommendationResponse, EvaluationDetail, EvaluationList, EvaluationListQuery, StartEvaluation, StartEvaluationResponse } from "@dairis/contracts";
import type { AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { approveRecommendation, evaluationDetail, evaluationView, mustEvaluation, startEvaluation } from "../quality/evaluations.js";
import { actorOf } from "../quality/format.js";

/** POST /v1/evaluations, GET /v1/evaluations, GET /v1/evaluations/:id, POST /v1/evaluations/:id/recommendation/approve. */
export async function evaluationRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/v1/evaluations", async (req, reply) => {
    const body = parseInput(StartEvaluation, req.body);
    const out = await startEvaluation(ctx, body, actorOf(ctx, req));
    return reply.status(out.duplicate ? 200 : 201).send(StartEvaluationResponse.parse({ evaluation: evaluationView(ctx, out.row), duplicate: out.duplicate, auditId: out.auditId }));
  });

  app.get("/v1/evaluations", async (req) => {
    const q = parseInput(EvaluationListQuery, req.query, "query");
    const rows = ctx.db.select().from(schema.evaluations).all().filter((r) => (!q.source || r.source === q.source) && (!q.route || r.route === q.route) && (!q.risk || r.risk === q.risk) && (!q.surveyId || r.surveyId === q.surveyId));
    const evaluations = rows.map((r) => evaluationView(ctx, r)).sort((a, b) => b.id.localeCompare(a.id));
    return EvaluationList.parse({ total: evaluations.length, evaluations });
  });

  app.get<{ Params: { id: string } }>("/v1/evaluations/:id", async (req) => EvaluationDetail.parse(evaluationDetail(ctx, mustEvaluation(ctx, req.params.id))));

  app.post<{ Params: { id: string } }>("/v1/evaluations/:id/recommendation/approve", async (req, reply) => {
    const body = parseInput(ApproveRecommendation, req.body);
    const approver = actorOf(ctx, req);
    mustEvaluation(ctx, req.params.id);
    const out = approveRecommendation(ctx, req.params.id, approver, body.note);
    if (!out.ok) return reply.status(409).send(ApprovalConflict.parse({ error: out.error, code: out.code, approvedBy: out.approvedBy, approvedAt: out.approvedAt }));
    const evaluation = evaluationView(ctx, mustEvaluation(ctx, req.params.id));
    return ApproveRecommendationResponse.parse({ evaluationId: out.evaluationId, approver: out.approver, approvedAt: out.approvedAt, auditId: out.auditId, approval: evaluation.approval });
  });
}
