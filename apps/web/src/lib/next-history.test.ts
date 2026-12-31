import { describe, expect, test } from "bun:test";

import { keepNextHistory } from "./next-history";

const NEXT = {
	__NA: true,
	__PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ["shop"] },
};

type Tab = Pick<History, "pushState" | "replaceState"> & { state: unknown };

/** The history of a browser, as far as it matters here. */
function browser(state: unknown): Tab {
	const history: Tab = {
		pushState: (data) => {
			history.state = data;
		},
		replaceState: (data) => {
			history.state = data;
		},
		state,
	};
	keepNextHistory(history);
	return history;
}

describe("an address rewritten while the page loads", () => {
	test("keeps what Next needs to come Back to it", () => {
		const history = browser(NEXT);
		history.replaceState(null, "", "/shop?q=Name+Tag");
		expect(history.state).toEqual(NEXT);
	});

	test("keeps the page's own mark beside it", () => {
		const history = browser(NEXT);
		history.pushState({ mark: 1 }, "", "/shop?item=2");
		expect(history.state).toEqual({ ...NEXT, mark: 1 });
	});

	test("leaves what Next writes alone", () => {
		const next = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: [] } };
		const history = browser(NEXT);
		history.pushState(next, "", "/cart");
		expect(history.state).toBe(next);
	});

	test("adds nothing before Next has written its part", () => {
		const history = browser(null);
		history.replaceState(null, "", "/shop");
		expect(history.state).toBeNull();
	});
});
