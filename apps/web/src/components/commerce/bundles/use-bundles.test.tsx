/// <reference types="bun" />
// A bundle whose price went up: Buy is refused, and the page then shows the
// new price, also when the player's own price had not loaded (#4769). The same
// for a bundle that holds other items now (#5848).
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";
import type { MyShopBundle, ShopBundle } from "@hype/contracts/shop-bundles";
import {
	QueryClient,
	QueryClientProvider,
	QueryObserver,
} from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { toast } from "@/lib/toast";

import { useBuyBundle } from "./use-bundles";

const BUNDLE: ShopBundle = {
	description: "",
	fullPrice: 2000,
	id: "a".repeat(24),
	items: [
		{
			id: "b".repeat(24),
			quantity: 2,
		} as ShopBundle["items"][number],
	],
	name: "Test Set",
	price: 1000,
	slug: "test-set",
	theme: null,
};
const MINE_KEY = ["commerce", "shop", "bundles", BUNDLE.slug, "mine"];
const NEW_PRICE = 1200;
const PRICE_CHANGED = {
	code: "PRICE_CHANGED",
	details: { currency: "credits", price: NEW_PRICE } as unknown,
	message: "The price changed.",
};

const realFetch = globalThis.fetch;
const failed = spyOn(toast, "error");
let sent: string[] = [];
let bodies: unknown[] = [];
let refusal = PRICE_CHANGED;

beforeEach(() => {
	sent = [];
	bodies = [];
	refusal = PRICE_CHANGED;
	failed.mockClear();
	globalThis.fetch = ((path: string, init?: RequestInit) => {
		sent.push(path);
		bodies.push(JSON.parse(String(init?.body)));
		return Promise.resolve(Response.json({ error: refusal }, { status: 409 }));
	}) as unknown as typeof fetch;
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

afterAll(() => {
	failed.mockRestore();
});

/** The open bundle page: the player's own price loads with `load`. */
async function openPage(load: (time: number) => Promise<MyShopBundle>) {
	const client = new QueryClient();
	let loads = 0;
	const price = new QueryObserver<MyShopBundle>(client, {
		queryFn: () => {
			loads += 1;
			return load(loads);
		},
		queryKey: MINE_KEY,
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const leave = price.subscribe(() => undefined);
	const settled = async () => {
		while (client.isFetching() > 0) {
			// biome-ignore lint/performance/noAwaitInLoops: until the load ended
			await new Promise((resolve) => setTimeout(resolve, 1));
		}
	};
	await settled();
	const got: ReturnType<typeof useBuyBundle>[] = [];
	const Page = () => {
		got.push(useBuyBundle(BUNDLE));
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	const { mutateAsync } = got[0] as ReturnType<typeof useBuyBundle>;
	return {
		buy: async (expected: number) => {
			await mutateAsync(expected).catch(() => undefined);
			await settled();
		},
		bundle: () => client.getQueryData<ShopBundle>(MINE_KEY.slice(0, -1)),
		leave,
		loads: () => loads,
		mine: () => client.getQueryData<MyShopBundle>(MINE_KEY),
	};
}

describe("a bundle whose price went up", () => {
	test("asks for my price again when it had not loaded", async () => {
		const page = await openPage((time) =>
			time === 1
				? Promise.reject(new Error("offline"))
				: Promise.resolve({ owned: [], price: NEW_PRICE })
		);
		expect(page.mine()).toBeUndefined();
		await page.buy(BUNDLE.price);
		expect(sent).toEqual([`/api/commerce/shop/bundles/${BUNDLE.slug}/buy`]);
		expect(failed).toHaveBeenCalledTimes(1);
		expect(page.loads()).toBe(2);
		expect(page.mine()?.price).toBe(NEW_PRICE);
		page.leave();
	});

	test("takes the price of the refusal when mine had loaded", async () => {
		const page = await openPage(() =>
			Promise.resolve({ owned: ["b"], price: 800 })
		);
		await page.buy(800);
		expect(page.loads()).toBe(1);
		expect(page.mine()).toEqual({ owned: ["b"], price: NEW_PRICE });
		page.leave();
	});
});

test("a bundle with other items now: the page shows them (#5848)", async () => {
	const page = await openPage(() =>
		Promise.resolve({ owned: [], price: 1000 })
	);
	const now: ShopBundle = {
		...BUNDLE,
		items: [{ id: "c".repeat(24), quantity: 1 } as ShopBundle["items"][number]],
	};
	refusal = {
		code: "BUNDLE_CHANGED",
		details: { bundle: now, mine: { owned: [], price: 900 } },
		message: "The items in this bundle changed.",
	};
	await page.buy(1000);
	expect(bodies).toEqual([
		{
			expectedItems: [{ itemId: "b".repeat(24), quantity: 2 }],
			expectedPrice: 1000,
		},
	]);
	expect(failed).toHaveBeenCalledTimes(1);
	expect(page.bundle()).toEqual(now);
	expect(page.mine()).toEqual({ owned: [], price: 900 });
	// From the refusal itself, not read again.
	expect(page.loads()).toBe(1);
	page.leave();
});
