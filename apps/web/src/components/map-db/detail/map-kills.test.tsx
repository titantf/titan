import { describe, expect, test } from "bun:test";
import type { MapDetail } from "@hype/contracts/maps";
import { renderToStaticMarkup } from "react-dom/server";

import { MapClasses } from "./map-classes";
import { MapRecords } from "./map-players";
import { killsRecorded } from "./view-model";

const scout = (kills: number, deaths: number): MapDetail["byClass"] => [
	{ class: "scout", deaths, kills, secondsPlayed: 3600 },
];

describe("a map without recorded kills, as in MvM", () => {
	test("has kills once anybody killed or died", () => {
		expect(killsRecorded([{ kills: 0 }, { kills: 0 }])).toBe(false);
		expect(killsRecorded([{ kills: 0 }, { kills: 1 }])).toBe(true);
		expect(killsRecorded([{ deaths: 1, kills: 0 }])).toBe(true);
	});

	test("shows the time of each class without a K/D", () => {
		const html = renderToStaticMarkup(<MapClasses byClass={scout(0, 0)} />);
		expect(html).toContain("Share of time");
		expect(html).not.toContain("K/D");
		expect(html).not.toContain("None");
		expect(
			renderToStaticMarkup(<MapClasses byClass={scout(6, 4)} />)
		).toContain("1.50");
	});

	test("links the mission records of an MvM map", () => {
		const mvm = renderToStaticMarkup(
			<MapRecords missionsMap="mvm_decoy" records={[]} />
		);
		expect(mvm).toContain("See the MvM records");
		expect(mvm).toContain("mvm_decoy");
		expect(mvm).not.toContain("No records set");
		expect(
			renderToStaticMarkup(<MapRecords missionsMap={null} records={[]} />)
		).toContain("No records set on this map yet.");
	});
});
