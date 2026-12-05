import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE saved_searches (
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      query TEXT NOT NULL CHECK (length(query) > 0),
      PRIMARY KEY (account_id, query)
    )
  `;
});
