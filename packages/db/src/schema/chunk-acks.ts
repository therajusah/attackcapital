import { integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { sessions } from "./sessions";

export const chunkAcks = pgTable(
  "chunk_acks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    chunkHash: text("chunk_hash").notNull(),
    storedAt: timestamp("stored_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("chunk_acks_session_index").on(table.sessionId, table.chunkIndex)],
);
