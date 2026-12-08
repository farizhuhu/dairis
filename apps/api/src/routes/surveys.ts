import type { FastifyInstance } from "fastify";
import { MailboxReadResponse, ReadMailbox, SendSurvey, SendSurveyResponse, SurveyDetailResponse, SurveyListQuery } from "@dairis/contracts";
import type { AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { readMailbox } from "../caira/mailbox.js";
import { createSurvey, surveyById, surveyInsights } from "../caira/surveys.js";
import { actorOf } from "../quality/format.js";
import { sessionWorld } from "../live/world.js";

/** Caira: POST /v1/surveys, GET /v1/surveys, GET /v1/surveys/:id, POST /v1/surveys/mailbox/read. */
export async function surveyRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/v1/surveys", async (req, reply) => {
    const body = parseInput(SendSurvey, req.body);
    const actor = actorOf(ctx, req);
    const { status, response } = await createSurvey(ctx, body, actor, sessionWorld(ctx, req));
    return reply.status(status).send(SendSurveyResponse.parse(response));
  });

  app.get("/v1/surveys", async (req) => {
    const q = parseInput(SurveyListQuery, req.query, "query");
    return surveyInsights(ctx, q.status, sessionWorld(ctx, req));
  });

  app.get<{ Params: { id: string } }>("/v1/surveys/:id", async (req) => SurveyDetailResponse.parse(surveyById(ctx, req.params.id, sessionWorld(ctx, req))));

  app.post("/v1/surveys/mailbox/read", async (req) => {
    const body = parseInput(ReadMailbox, req.body);
    return MailboxReadResponse.parse(await readMailbox(ctx, body.unreadOnly, actorOf(ctx, req), sessionWorld(ctx, req)));
  });
}
