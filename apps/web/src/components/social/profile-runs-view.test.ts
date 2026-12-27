// The Runs tab of a profile (#1983): what it asks for and what it remembers.
import { describe, expect, test } from "bun:test";

import {
	PROFILE_RUNS,
	type ProfileRunsView,
	profileRunsQuery,
} from "./profile-runs-view";

const VIEW: ProfileRunsView = {
	best: true,
	class: "medic",
	invalid: true,
	map: "mvm_coaltown",
	mode: "x1000",
	tier: "expert",
};

describe("the runs of a profile", () => {
	test("ask for the choices only: the player is in the path", () => {
		expect(profileRunsQuery(PROFILE_RUNS.defaults)).toEqual({});
		expect(profileRunsQuery(VIEW)).toEqual({
			best: "1",
			class: "medic",
			invalid: "1",
			map: "mvm_coaltown",
			mode: "x1000",
			tier: "expert",
		});
	});

	test("the choices come back on the next visit", () => {
		const saved = new Map<string, string>();
		const store = {
			getItem: (key: string) => saved.get(key) ?? null,
			setItem: (key: string, value: string) => {
				saved.set(key, value);
			},
		};
		PROFILE_RUNS.save(VIEW, store);
		expect(PROFILE_RUNS.read(store)).toEqual(VIEW);
		expect(PROFILE_RUNS.isDefault(VIEW)).toBe(false);
	});

	test("a saved choice that cannot be is left out", () => {
		const store = {
			getItem: () =>
				JSON.stringify({ class: "civilian", map: "a b/c", mode: "x1000" }),
			setItem: () => undefined,
		};
		expect(PROFILE_RUNS.read(store)).toEqual({ mode: "x1000" });
	});
});
