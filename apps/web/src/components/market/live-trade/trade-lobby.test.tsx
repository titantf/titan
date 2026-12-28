/// <reference types="bun" />
// A list that did not load is not an empty one: "nobody is online" would be a
// wrong answer, so the page says that it failed and offers Retry.
import { expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { LiveTradeLobby } from "./trade-lobby";

const NOBODY = "Nobody who takes offers from you is online";
const FAILED = "load who is online";

const lobby = (error: unknown) =>
	renderWithSwitches(
		<LiveTradeLobby
			candidates={[]}
			error={error}
			onInvite={() => undefined}
			onInviteByName={() => undefined}
			onRetry={() => undefined}
		/>,
		null
	);

test("a failed load of the online players says so, with Retry", () => {
	const html = lobby(new Error("The server is busy."));
	expect(html).toContain(FAILED);
	expect(html).toContain("The server is busy.");
	expect(html).toContain("Retry");
	expect(html).not.toContain(NOBODY);
});

test("an empty list still says that nobody is online", () => {
	const html = lobby(null);
	expect(html).toContain(NOBODY);
	expect(html).not.toContain(FAILED);
});
