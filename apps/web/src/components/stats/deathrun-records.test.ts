// The Deathrun records (#4164): addresses and choices.
import { describe, expect, test } from "bun:test";

import {
	deathrunHref,
	deathrunQuery,
	deathrunView,
	isNarrowed,
	usualSort,
} from "./deathrun-records";

const SERVER = "6769f0000000000000000abc";

describe("the choices of the Deathrun records", () => {
	test("come from the address and go back into it", () => {
		const view = deathrunView({
			group: "x1000",
			map: "DR_Bank_v11",
			page: "3",
			q: " heavy ",
			runs: "free",
			server: SERVER.toUpperCase(),
			sort: "newest",
		});
		expect(view).toEqual({
			group: "x1000",
			map: "dr_bank_v11",
			page: 3,
			q: "heavy",
			runs: "free",
			server: SERVER,
			sort: "newest",
		});
		expect(deathrunView(deathrunQuery(view))).toEqual(view);
		expect(isNarrowed(view)).toBe(true);
	});

	test("one that cannot be is left out", () => {
		const view = deathrunView({
			group: "x5",
			map: "a b/c",
			page: "-4",
			runs: "slow",
			server: "hk",
			sort: "best",
		});
		expect(deathrunQuery(view)).toEqual({});
		expect(String(deathrunHref(view))).toBe("/deathrun");
		expect(isNarrowed(view)).toBe(false);
		expect(deathrunView({ page: "99999" }).page).toBe(1000);
	});

	test("the order alone does not narrow the list", () => {
		expect(isNarrowed(deathrunView({ sort: "fastest" }))).toBe(false);
	});

	test("a map opens with its fastest runners, all maps with the newest", () => {
		expect(usualSort({ map: "dr_bank_v11" })).toBe("fastest");
		expect(usualSort({ map: "" })).toBe("newest");
		expect(String(deathrunHref({ map: "dr_bank_v11" }))).toBe(
			"/deathrun?map=dr_bank_v11"
		);
	});
});
