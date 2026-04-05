import { env } from "@my-better-t-app/env/server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { sessionsRouter } from "./routes/sessions";
import { transcribeWs, websocket } from "./routes/transcribe-ws";

const app = new Hono();

app.use(logger());
app.use(
  "/*",
  cors({
    origin: env.CORS_ORIGIN,
    allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
  }),
);

app.get("/", (c) => {
  return c.text("OK");
});

app.route("/api/sessions", sessionsRouter);
app.route("/", transcribeWs);

export default {
  port: 3000,
  fetch: app.fetch,
  websocket,
};
