import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  durationSeconds: integer("duration_seconds"),
  speakerCount: integer("speaker_count"),
  status: text("status").notNull().default("recording"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
