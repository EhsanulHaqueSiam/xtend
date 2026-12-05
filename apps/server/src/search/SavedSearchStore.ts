import { SavedSearchError, type SavedSearchInput, type SavedSearchList } from "@xtend/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import { CURRENT_ACCOUNT } from "../persistence/account.ts";

export class SavedSearchStore extends Context.Service<
  SavedSearchStore,
  {
    readonly list: Effect.Effect<SavedSearchList, SavedSearchError>;
    readonly save: (input: SavedSearchInput) => Effect.Effect<void, SavedSearchError>;
    readonly unsave: (input: SavedSearchInput) => Effect.Effect<void, SavedSearchError>;
  }
>()("xtend/search/SavedSearchStore") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const current = sql.literal(CURRENT_ACCOUNT);

  const list = sql<{ account_id: number; query: string | null }>`
    SELECT a.id AS account_id, s.query FROM accounts a
    LEFT JOIN saved_searches s ON s.account_id = a.id
    WHERE a.id = ${current} ORDER BY s.query COLLATE NOCASE, s.query
  `.pipe(
    Effect.mapError((cause) => new SavedSearchError({ operation: "list", cause })),
    Effect.flatMap((rows) => {
      const accountId = rows[0]?.account_id;
      if (accountId === undefined)
        return Effect.fail(new SavedSearchError({ operation: "list", cause: "No active account" }));
      return Effect.succeed({ accountId, queries: rows.flatMap((row) => row.query ?? []) });
    }),
    Effect.withSpan("SavedSearchStore.list"),
  );

  const save = Effect.fn("SavedSearchStore.save")(
    function* ({ query, accountId }: SavedSearchInput) {
      yield* sql`
        INSERT INTO saved_searches (account_id, query) VALUES (${accountId ?? current}, ${query})
        ON CONFLICT(account_id, query) DO NOTHING
      `;
    },
    Effect.mapError((cause) => new SavedSearchError({ operation: "save", cause })),
  );

  const unsave = Effect.fn("SavedSearchStore.unsave")(
    function* ({ query, accountId }: SavedSearchInput) {
      yield* sql`DELETE FROM saved_searches WHERE account_id = ${accountId ?? current} AND query = ${query}`;
    },
    Effect.mapError((cause) => new SavedSearchError({ operation: "unsave", cause })),
  );

  return SavedSearchStore.of({ list, save, unsave });
});

export const layer = Layer.effect(SavedSearchStore, make);
