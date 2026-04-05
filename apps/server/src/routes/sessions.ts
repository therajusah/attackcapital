import { Hono } from "hono";
import { db } from "@my-better-t-app/db";
import { sessions, segments } from "@my-better-t-app/db/schema";
import { eq, desc, asc } from "drizzle-orm";

const sessionsRouter = new Hono();

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const UUID_REGEX = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

sessionsRouter.get("/", async (c) => {
  const limitParam = Number(c.req.query("limit") ?? DEFAULT_PAGE_SIZE);
  const limit = Math.min(Math.max(1, limitParam), MAX_PAGE_SIZE);
  const offset = Number(c.req.query("offset") ?? 0);

  const results = await db
    .select()
    .from(sessions)
    .orderBy(desc(sessions.startedAt))
    .limit(limit)
    .offset(offset);

  return c.json({ sessions: results, limit, offset });
});

sessionsRouter.get("/:id", async (c) => {
  const sessionId = c.req.param("id");
  if (!UUID_REGEX.test(sessionId)) {
    return c.json({ error: "Invalid session ID format" }, 400);
  }

  const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);

  if (!session) {
    return c.json({ error: "Session not found" }, 404);
  }

  const sessionSegments = await db
    .select()
    .from(segments)
    .where(eq(segments.sessionId, sessionId))
    .orderBy(asc(segments.segmentIndex));

  return c.json({ session, segments: sessionSegments });
});

sessionsRouter.delete("/:id", async (c) => {
  const sessionId = c.req.param("id");
  if (!UUID_REGEX.test(sessionId)) {
    return c.json({ error: "Invalid session ID format" }, 400);
  }

  const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);

  if (!session) {
    return c.json({ error: "Session not found" }, 404);
  }

  await db.delete(sessions).where(eq(sessions.id, sessionId));

  return c.json({ deleted: true });
});

sessionsRouter.get("/:id/export", async (c) => {
  const sessionId = c.req.param("id");
  if (!UUID_REGEX.test(sessionId)) {
    return c.json({ error: "Invalid session ID format" }, 400);
  }

  const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);

  if (!session) {
    return c.json({ error: "Session not found" }, 404);
  }

  const sessionSegments = await db
    .select()
    .from(segments)
    .where(eq(segments.sessionId, sessionId))
    .orderBy(asc(segments.segmentIndex));

  const lines = sessionSegments.map((seg) => `[${seg.speakerLabel}] ${seg.text}`);

  return c.text(lines.join("\n"));
});

export { sessionsRouter };
