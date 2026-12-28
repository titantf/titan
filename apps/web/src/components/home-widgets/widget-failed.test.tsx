/// <reference types="bun" />
import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { firstLoad, retryFailed, WidgetFailed } from "./widget-failed";

describe("a widget whose data did not load", () => {
	test("says so and has a button to try again", () => {
		const html = renderToStaticMarkup(
			<WidgetFailed queries={[]}>Could not load the drops.</WidgetFailed>
		);
		expect(html).toContain("Could not load the drops.");
		expect(html).toContain("Try again</button>");
	});

	test("stays while it is read again, with its button locked", () => {
		expect(firstLoad({ data: undefined, isFetched: false })).toBe(true);
		expect(firstLoad({ data: undefined, isFetched: true })).toBe(false);
		expect(firstLoad({ data: [], isFetched: false })).toBe(false);
		const render = (isFetching: boolean, data?: unknown) =>
			renderToStaticMarkup(
				<WidgetFailed queries={[{ data, isFetching, refetch: () => null }]}>
					Could not load the drops.
				</WidgetFailed>
			);
		expect(render(true)).toContain('aria-busy="true"');
		expect(render(true)).toContain("Could not load the drops.");
		expect(render(false)).toContain('aria-busy="false"');
		expect(render(true, [])).toContain('aria-busy="false"');
	});

	test("reads again only what is missing", () => {
		const missing = mock(() => undefined);
		const loaded = mock(() => undefined);
		retryFailed([
			{ data: undefined, refetch: missing },
			{ data: { items: [] }, refetch: loaded },
		]);
		expect(missing).toHaveBeenCalledTimes(1);
		expect(loaded).not.toHaveBeenCalled();
	});
});
