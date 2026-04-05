import { integer, pgTable, real, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { sessions } from "./sessions";

export const segments = pgTable(
  "segments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    segmentIndex: integer("segment_index").notNull(),
    speakerLabel: text("speaker_label").notNull(),
    text: text("text").notNull(),
    startTimeMs: integer("start_time_ms").notNull(),
    endTimeMs: integer("end_time_ms").notNull(),
    confidence: real("confidence"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("segments_session_index").on(table.sessionId, table.segmentIndex)],
);
