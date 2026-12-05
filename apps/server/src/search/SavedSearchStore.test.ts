import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as AccountStore from "../accounts/AccountStore.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as SavedSearchStore from "./SavedSearchStore.ts";

const layerTest = Layer.mergeAll(AccountStore.layer, SavedSearchStore.layer).pipe(
  Layer.provide(Sqlite.layerMemory),
);

it.effect("saves distinct queries and removes them independently for each account", () =>
  Effect.gen(function* () {
    const searches = yield* SavedSearchStore.SavedSearchStore;
    const accounts = yield* AccountStore.AccountStore;
    const query = '"design system" min_faves:10';
    const first = yield* searches.list;
    expect(first.queries).toEqual([]);
    yield* searches.save({ query });
    yield* searches.save({ query });
    expect((yield* searches.list).queries).toEqual([query]);

    const second = (yield* accounts.create({ handle: "client", label: "Client" })).accounts.find(
      (account) => account.label === "Client",
    )!;
    yield* accounts.select(second.id);
    expect(yield* searches.list).toEqual({ accountId: second.id, queries: [] });
    yield* searches.save({ query });
    yield* searches.unsave({ accountId: first.accountId, query });
    expect((yield* searches.list).queries).toEqual([query]);

    yield* accounts.select(first.accountId);
    expect((yield* searches.list).queries).toEqual([]);
    yield* accounts.select(second.id);
    yield* searches.unsave({ query });
    yield* searches.unsave({ query });
    expect((yield* searches.list).queries).toEqual([]);
  }).pipe(Effect.provide(layerTest)),
);
