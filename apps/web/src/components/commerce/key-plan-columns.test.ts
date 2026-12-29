/// <reference types="bun" />
import { expect, test } from "bun:test";

import { keyPlanColumns } from "./key-plan-columns";

test("up to four plans stand in one full row", () => {
	for (const plans of [1, 2, 3, 4]) {
		expect(keyPlanColumns(plans)).toBe(`sm:grid-cols-${plans}`);
	}
});

test("more plans go on in rows of three", () => {
	expect(keyPlanColumns(5)).toBe("sm:grid-cols-3");
	expect(keyPlanColumns(6)).toBe("sm:grid-cols-3");
});
