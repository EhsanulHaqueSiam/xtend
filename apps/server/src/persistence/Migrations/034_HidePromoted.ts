import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// Whether Xtend's native X lists leave X's promoted posts out. Off by default: they show with
// X's Ad label, as on X.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE settings ADD COLUMN hide_promoted INTEGER NOT NULL DEFAULT 0`;
});
