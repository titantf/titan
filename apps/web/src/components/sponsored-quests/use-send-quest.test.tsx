/// <reference types="bun" />
// A refused quest reads the balance and the quests again and keeps what was
// typed (#6091).
import { afterEach, expect, test } from "bun:test";
import type { SponsoredQuestCreateInput } from "@hype/contracts/sponsored-quests";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { useSendQuest } from "./use-send-quest";

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

test("a refused quest refreshes the page and is not sent", async () => {
	globalThis.fetch = (() =>
		Promise.resolve(
			Response.json(
				{ error: { code: "OPEN_LIMIT", message: "No" } },
				{ status: 409 }
			)
		)) as unknown as typeof fetch;
	const calls: string[] = [];
	const got: ReturnType<typeof useSendQuest>[] = [];
	const Page = () => {
		got.push(
			useSendQuest(
				() => calls.push("refresh"),
				() => calls.push("sent")
			)
		);
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<Page />
		</QueryClientProvider>
	);
	const body = {} as SponsoredQuestCreateInput;
	await expect(got[0]?.mutateAsync(body)).rejects.toThrow();
	expect(calls).toEqual(["refresh"]);
});
