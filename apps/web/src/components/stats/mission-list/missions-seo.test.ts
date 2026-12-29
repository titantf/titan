/// <reference types="bun" />
// /missions?map=<any text> put that text in the title and could be indexed.
import { describe, expect, mock, test } from "bun:test";

import { missionList } from "./mission-list-fixtures";
import { parseMissionList } from "./url-state";

mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const { missionsSeo } = await import("./missions-seo");

const NOINDEX = { follow: true, index: false };
const stateOf = (map: string) => parseMissionList({ map }, false);

describe("missionsSeo", () => {
	test("without a map it is the list of every mission", () => {
		const seo = missionsSeo(null);
		expect(seo.title).toBe("MvM missions");
		expect(seo.alternates?.canonical).toBe("https://titan.tf/missions");
		expect(seo.robots).toBeUndefined();
	});

	test("a map with missions has its own title and address", () => {
		const seo = missionsSeo({
			first: missionList(),
			state: stateOf("MVM_Decoy"),
		});
		expect(seo.title).toBe("Decoy: MvM missions");
		expect(seo.alternates?.canonical).toBe(
			"https://titan.tf/missions?map=mvm_decoy"
		);
		expect(seo.robots).toBeUndefined();
	});

	test("a map without missions is not named and not indexed", () => {
		const seo = missionsSeo({
			first: { ...missionList(), items: [], maps: [], total: 0 },
			state: stateOf("mvm_not_a_map"),
		});
		expect(seo.title).toBe("MvM missions");
		expect(seo.alternates?.canonical).toBe("https://titan.tf/missions");
		expect(seo.robots).toEqual(NOINDEX);
	});

	test("text that cannot be a map is left out, as in the list", () => {
		const seo = missionsSeo({
			first: missionList(),
			state: stateOf("free keys at example"),
		});
		expect(seo.title).toBe("MvM missions");
		expect(seo.alternates?.canonical).toBe("https://titan.tf/missions");
	});

	test("a list that could not be read keeps the map in search", () => {
		const seo = missionsSeo({ state: stateOf("mvm_decoy") });
		expect(seo.title).toBe("Decoy: MvM missions");
		expect(seo.robots).toBeUndefined();
	});
});
