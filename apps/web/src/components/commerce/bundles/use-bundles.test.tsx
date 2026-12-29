/// <reference types="bun" />
// A bundle whose price went up: Buy is refused, and the page then shows the
// new price, also when the player's own price had not loaded (#4769).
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
	items: [],
	name: "Test Set",
	price: 1000,
	slug: "test-set",
	theme: null,
};
const MINE_KEY = ["commerce", "shop", "bundles", BUNDLE.slug, "mine"];
const NEW_PRICE = 1200;

const realFetch = globalThis.fetch;
const failed = spyOn(toast, "error");
let sent: string[] = [];

beforeEach(() => {
	sent = [];
	failed.mockClear();
	globalThis.fetch = ((path: string) => {
		sent.push(path);
		return Promise.resolve(
			Response.json(
				{
					error: {
						code: "PRICE_CHANGED",
						details: { currency: "credits", price: NEW_PRICE },
						message: "The price changed.",
					},
				},
				{ status: 409 }
			)
		);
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
