/// <reference types="bun" />
// A refusal that says the form is out of date closes it and reads the numbers
// again; one that only asks for a second Save leaves it open (#6086, #6088).
import { afterEach, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { GOAL_KEY, useSave } from "./goal-forms";

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

/** Save once while the server refuses with this code. */
async function refusedWith(code: string) {
	globalThis.fetch = (() =>
		Promise.resolve(
			Response.json({ error: { code, message: "No" } }, { status: 409 })
		)) as unknown as typeof fetch;
	const client = new QueryClient();
	client.setQueryData(GOAL_KEY, { pool: [] });
	const got: ReturnType<typeof useSave>[] = [];
	let closed = 0;
	const Page = () => {
		got.push(
			useSave("/week", () => {
				closed += 1;
			})
		);
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	await expect(got[0]?.mutateAsync({ goal: 5 })).rejects.toThrow();
	return { closed, stale: client.getQueryState(GOAL_KEY)?.isInvalidated };
}

test("an outdated form closes and the numbers load again", async () => {
	expect(await refusedWith("EDIT_CONFLICT")).toEqual({
		closed: 1,
		stale: true,
	});
});

test("a goal that is met at once keeps the form open", async () => {
	expect(await refusedWith("GOAL_MET_NOW")).toEqual({
		closed: 0,
		stale: false,
	});
});
