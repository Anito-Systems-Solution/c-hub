// M0-13/AC6: what each of two scenario files does in its own database.
import type { Chub } from "../harness/index.js";

/** Inserts one row into a scratch table in the file's database and returns how many rows the table has. */
export function insertScratchRowAndCount(chub: Chub): number {
  chub.db.execute("create table if not exists scratch (id serial primary key, note text)");
  chub.db.execute("insert into scratch (note) values ('mine')");
  const [row] = chub.db.query<{ count: number }>("select count(*)::int as count from scratch");
  return row?.count ?? 0;
}
