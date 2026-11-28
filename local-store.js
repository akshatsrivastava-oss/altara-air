import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export function localStore(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, "travelers.sqlite"));
  db.exec(
    "CREATE TABLE IF NOT EXISTS travelers (id TEXT PRIMARY KEY, data TEXT NOT NULL)",
  );
  const read = db.prepare("SELECT data FROM travelers WHERE id=?");
  const insert = db.prepare("INSERT INTO travelers(id,data) VALUES (?,?)");
  const update = db.prepare("UPDATE travelers SET data=? WHERE id=?");
  const leases = new Map();
  const bursts = new Map();
  return {
    read: (id) => read.get(id)?.data,
    create: (id, data) => insert.run(id, data),
    lock(id, lease) {
      if (leases.has(id)) return false;
      leases.set(id, lease);
      return true;
    },
    save(id, lease, data) {
      return leases.get(id) === lease && update.run(data, id).changes === 1;
    },
    unlock(id, lease) {
      if (leases.get(id) === lease) leases.delete(id);
    },
    allowRequest(address) {
      const now = Date.now();
      for (const [ip, bucket] of bursts)
        if (now - bucket.start >= 60000) bursts.delete(ip);
      const bucket = bursts.get(address) || { start: now, count: 0 };
      bursts.set(address, bucket);
      return ++bucket.count <= 24;
    },
  };
}
