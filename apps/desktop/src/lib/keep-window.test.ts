import { describe, expect, test } from "bun:test";

import { countHolds } from "./keep-window";

describe("keeping the window", () => {
	test("is told once, and ends with the last reason", () => {
		const said: boolean[] = [];
		const hold = countHolds((keep) => said.push(keep));
		const party = hold();
		const question = hold();
		party();
		expect(said).toEqual([true]);
		question();
		expect(said).toEqual([true, false]);
		hold();
		expect(said).toEqual([true, false, true]);
	});
});
