/// <reference types="bun" />
// Quick presses on hearts are saved one after another, and one that fails
// takes back its own heart only (#4987).
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";
import type { WishIds } from "@hype/contracts/wishlist";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { toast } from "@/lib/toast";

import { useToggleWish, WISH_IDS_KEY } from "./use-wishlist";

const realFetch = globalThis.fetch;
const failed = spyOn(toast, "error");

beforeEach(() => {
	failed.mockClear();
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

afterAll(() => {
	failed.mockRestore();
});

/** A page whose list has one item, and the press on a heart. */
function openPage() {
	const client = new QueryClient();
	client.setQueryData<WishIds>(WISH_IDS_KEY, { ids: ["old"], max: 200 });
	const got: ReturnType<typeof useToggleWish>[] = [];
	const Page = () => {
		got.push(useToggleWish());
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	return {
		client,
		ids: () => client.getQueryData<WishIds>(WISH_IDS_KEY)?.ids,
		press: (got[0] as ReturnType<typeof useToggleWish>).mutate,
	};
}

/** Once every save has ended, its answer included. */
const saved = (client: QueryClient) =>
	new Promise<void>((resolve) => {
		const stop = client.getMutationCache().subscribe(() => {
			if (client.isMutating() === 0) {
				stop();
				resolve();
			}
		});
	});

describe("two quick presses", () => {
	test("on one heart are saved in their order, one at a time", async () => {
		const { client, ids, press } = openPage();
		const log: string[] = [];
		globalThis.fetch = (async (_path: string, init: RequestInit) => {
			log.push(`${init.method} sent`);
			await new Promise((resolve) => setTimeout(resolve, 5));
			log.push(`${init.method} saved`);
			return Response.json({ itemId: "a", wished: init.method === "PUT" });
		}) as unknown as typeof fetch;
		press({ itemId: "a", on: true });
		press({ itemId: "a", on: false });
		await saved(client);
		expect(log).toEqual([
			"PUT sent",
			"PUT saved",
			"DELETE sent",
			"DELETE saved",
		]);
		expect(ids()).toEqual(["old"]);
	});

	test("on two hearts: the one that fails leaves the other", async () => {
		const { client, ids, press } = openPage();
		globalThis.fetch = ((path: string) =>
			Promise.resolve(
				path.endsWith("/a")
					? Response.json(
							{ error: { code: "NO", message: "No" } },
							{ status: 409 }
						)
					: Response.json({ itemId: "b", wished: true })
			)) as unknown as typeof fetch;
		press({ itemId: "a", on: true });
		press({ itemId: "b", on: true });
		await saved(client);
		expect(ids()).toEqual(["b", "old"]);
		expect(failed).toHaveBeenCalledTimes(1);
	});
});
