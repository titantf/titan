/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { CartVoucher, MyVouchers } from "@hype/contracts/vouchers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { formatDate, formatDateTime } from "@/lib/format";

import { CartVoucherBox } from "./cart-voucher";
import { VOUCHERS_KEY } from "./use-set-voucher";

const EXPIRES = "2026-07-15T14:05:00.000Z";

const facts = {
	expiresAt: EXPIRES,
	id: "65f000000000000000000001",
	items: [],
	kind: "fixed" as const,
	name: "Summer voucher",
	value: 100,
};

function render(voucher?: CartVoucher) {
	const client = new QueryClient();
	client.setQueryData<MyVouchers>(VOUCHERS_KEY, {
		items: [{ ...facts, count: 1, gift: false }],
	});
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<CartVoucherBox voucher={voucher} />
		</QueryClientProvider>
	);
}

// A failed list looked the same as owning no voucher (#6064).
describe("the list of my vouchers", () => {
	const FAILED = "load your vouchers.";

	const draw = (client: QueryClient) =>
		renderToStaticMarkup(
			<QueryClientProvider client={client}>
				<CartVoucherBox />
			</QueryClientProvider>
		);

	test("says when it could not be loaded, and offers another try", async () => {
		// Without it the first render starts over and hides the error.
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false, retryOnMount: false } },
		});
		await client.prefetchQuery({
			queryFn: () => Promise.reject(new Error("offline")),
			queryKey: VOUCHERS_KEY,
		});
		const html = draw(client);
		expect(html).toContain(FAILED);
		expect(html).toContain("Try again");
	});

	test("says nothing for a player without vouchers", () => {
		const client = new QueryClient();
		client.setQueryData<MyVouchers>(VOUCHERS_KEY, { items: [] });
		expect(draw(client)).not.toContain(FAILED);
	});
});

describe("a voucher ends at a minute, so the cart says the time", () => {
	const until = formatDateTime(EXPIRES);

	test("in the cart", () => {
		const html = render({ ...facts, code: null, discount: 100, problem: null });
		expect(until).not.toBe(formatDate(EXPIRES));
		expect(html).toContain(`Works until ${until}`);
	});

	test("in the list to choose from", () => {
		expect(render()).toContain(`Until ${until}.`);
	});

	test("not once it has expired", () => {
		const html = render({
			...facts,
			code: null,
			discount: 0,
			problem: "expired",
		});
		expect(html).toContain("This voucher has expired.");
		expect(html).not.toContain(until);
	});
});
