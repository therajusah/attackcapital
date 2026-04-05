import "dotenv/config";
import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  server: {
    DATABASE_URL: z.string().min(1),
    CORS_ORIGIN: z.url(),
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    WHISPER_SERVER_URL: z.string().default("http://localhost:8080"),
    PYANNOTE_SERVER_URL: z.string().default("http://localhost:8081"),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
});
