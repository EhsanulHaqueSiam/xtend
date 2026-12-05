import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// Whether videos and GIFs in Xtend's X lists play on their own while in view. On by default, as
// X's Autoplay is.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE settings ADD COLUMN video_autoplay INTEGER NOT NULL DEFAULT 1`;
});
