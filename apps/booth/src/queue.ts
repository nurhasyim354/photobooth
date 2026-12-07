import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export type UploadKind = "capture" | "render";

export type UploadRow = {
  id: string;
  session_id: string;
  kind: UploadKind;
  file_path: string;
  shot_index: number | null;
  attempt: number | null;
  tries: number;
  next_at: number;
};

export class UploadQueue {
  private readonly db: DatabaseSync;

  constructor(
    file: string,
    private readonly upload: (row: UploadRow) => Promise<void>,
  ) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS uploads (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        file_path TEXT NOT NULL,
        shot_index INTEGER,
        attempt INTEGER,
        tries INTEGER NOT NULL,
        next_at INTEGER NOT NULL
      )
    `);
  }

  enqueue(input: {
    sessionId: string;
    kind: UploadKind;
    filePath: string;
    shotIndex: number | null;
    attempt: number | null;
  }) {
    this.db
      .prepare(
        "INSERT INTO uploads (id, session_id, kind, file_path, shot_index, attempt, tries, next_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
      )
      .run(randomUUID(), input.sessionId, input.kind, input.filePath, input.shotIndex, input.attempt, Date.now());
  }

  count(): number {
    const rows = this.db.prepare("SELECT id FROM uploads").all() as Array<{ id: string }>;
    return rows.length;
  }

  countFor(sessionId: string): number {
    const rows = this.db.prepare("SELECT id FROM uploads WHERE session_id = ?").all(sessionId) as Array<{ id: string }>;
    return rows.length;
  }

  async flush(force = false) {
    const now = Date.now();
    const rows = (this.db.prepare("SELECT * FROM uploads").all() as UploadRow[]).sort((a, b) => {
      const rank = Number(a.kind === "render") - Number(b.kind === "render");
      return rank || a.next_at - b.next_at;
    });
    const capturesLeft = new Map<string, number>();
    for (const row of rows) {
      if (row.kind === "capture") capturesLeft.set(row.session_id, (capturesLeft.get(row.session_id) ?? 0) + 1);
    }
    for (const row of rows) {
      if (row.kind === "render" && (capturesLeft.get(row.session_id) ?? 0) > 0) continue;
      if (!force && row.next_at > now) continue;
      try {
        await this.upload(row);
        this.db.prepare("DELETE FROM uploads WHERE id = ?").run(row.id);
        if (row.kind === "capture") {
          const left = (capturesLeft.get(row.session_id) ?? 1) - 1;
          if (left <= 0) capturesLeft.delete(row.session_id);
          else capturesLeft.set(row.session_id, left);
        }
      } catch {
        const tries = row.tries + 1;
        const delay = Math.min(60_000, 1000 * 2 ** Math.min(tries, 6));
        this.db.prepare("UPDATE uploads SET tries = ?, next_at = ? WHERE id = ?").run(tries, Date.now() + delay, row.id);
      }
    }
  }

  close() {
    this.db.close();
  }
}
