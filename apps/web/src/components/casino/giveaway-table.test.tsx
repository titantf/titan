/// <reference types="bun" />
// An ended giveaway without a winner says where its items went.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { Outcome } from "./giveaway-table";
import type { GiveawayRow } from "./types";

const returned = (fromPool?: boolean) =>
	renderToStaticMarkup(
		<Outcome
			ended
			row={{ fromPool, returnedToHost: true, winner: null } as GiveawayRow}
		/>
	);

test("items of the host are back with the host", () => {
	expect(returned()).toContain("Returned to host");
});

test("items of a guild are back in its prize pool", () => {
	expect(returned(true)).toContain("Returned to the prize pool");
});
