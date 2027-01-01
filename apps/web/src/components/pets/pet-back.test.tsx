/// <reference types="bun" />
// Back brings the first answer of a visited page again: the pet pages must
// know how old it is, and a stadium that changed is not kept in the list.
import { afterEach, describe, expect, mock, test } from "bun:test";
import type { PetBookResponse } from "@hype/contracts/pets/api";
import type { PetBreedingResponse } from "@hype/contracts/pets/breeding-api";
import type { ExpeditionsResponse } from "@hype/contracts/pets/expeditions-api";
import type { StadiumDetail } from "@hype/contracts/pets/stadiums-api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { seenAt } from "@/lib/page-answer";

import { useBredEgg } from "./breeding/breeding-api";
import { useExpeditions } from "./expeditions/expeditions-api";
import { PETS_KEY } from "./pet-api";
import { usePetBook } from "./petdex/use-pet-book";
import { useCallPetBack, useStadium } from "./stadiums/stadiums-api";

const STADIUM = { map: "pl_upward" } as StadiumDetail;
const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

/** What `useHook` gives a page, with the queries and the router it used. */
function open<T>(useHook: () => T) {
	const client = new QueryClient();
	const refresh = mock(() => undefined);
	const got: T[] = [];
	const Page = () => {
		got.push(useHook());
		return null;
	};
	renderToStaticMarkup(
		<AppRouterContext.Provider
			value={{ refresh } as unknown as AppRouterInstance}
		>
			<QueryClientProvider client={client}>
				<Page />
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);
	return { client, hook: got[0] as T, refresh };
}

describe("an old answer that Back brings again keeps its age", () => {
	const OLD = Date.now() - 400_000;

	test("on the expeditions", () => {
		const answer = {} as ExpeditionsResponse;
		seenAt(answer, OLD);
		const { client } = open(() => useExpeditions(answer));
		const state = client.getQueryState([...PETS_KEY, "expeditions"]);
		expect(state?.dataUpdatedAt).toBe(OLD);
	});

	test("on the breeding page", () => {
		const answer = {} as PetBreedingResponse;
		seenAt(answer, OLD);
		const { client } = open(() => useBredEgg(answer, true));
		const state = client.getQueryState([...PETS_KEY, "breeding"]);
		expect(state?.dataUpdatedAt).toBe(OLD);
	});

	test("on a stadium", () => {
		const answer = { ...STADIUM };
		seenAt(answer, OLD);
		const { client } = open(() => useStadium(answer));
		const state = client.getQueryState([...PETS_KEY, "stadium", answer.map]);
		expect(state?.dataUpdatedAt).toBe(OLD);
	});

	test("in the Petdex", () => {
		const answer = {} as PetBookResponse;
		seenAt(answer, OLD);
		const { client } = open(() => usePetBook("me", { initial: answer }));
		const state = client.getQueryState([...PETS_KEY, "book", "me"]);
		expect(state?.dataUpdatedAt).toBe(OLD);
	});
});

test("a stadium that changed drops the pages the router keeps", async () => {
	globalThis.fetch = (() =>
		Promise.resolve(Response.json(STADIUM))) as unknown as typeof fetch;
	const { client, hook, refresh } = open(() => useCallPetBack(STADIUM.map));
	await hook.mutateAsync({});
	expect(refresh).toHaveBeenCalledTimes(1);
	client.clear();
});
