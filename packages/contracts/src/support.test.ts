import { expect, test } from "bun:test";

import { ticketCategoryLabel } from "./support";

test("a ticket category reads as it is spelled, not as it is stored", () => {
	expect(ticketCategoryLabel("Harrassment")).toBe("Harassment");
	expect(ticketCategoryLabel("Cheating")).toBe("Cheating");
});
