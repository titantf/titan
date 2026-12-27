import { describe, expect, test } from "bun:test";

import type { LiveEvents, LiveRaid } from "./live-events";
import {
	atTitle,
	campaignTimes,
	countLabel,
	endsLine,
	goalShown,
	legendJoinServer,
	liveCount,
	metaLine,
	nextLine,
	raidMeta,
	raidServers,
} from "./live-events";
import { mockLiveEvents, noLiveEvents } from "./mock-live";
import { mockServers } from "./mock-servers";
import type { Server } from "./types";

const MIN = 60_000;
const HOUR = 60 * MIN;
const now = Date.parse("2026-12-19T09:21:00Z");
const after = (ms: number) => new Date(now + ms).toISOString();

describe("liveCount", () => {
	test("counts the cards; 0 hides the row", () => {
		expect(liveCount(undefined)).toBe(0);
		expect(liveCount(null)).toBe(0);
		expect(liveCount(noLiveEvents)).toBe(0);
		const raidOnly: LiveEvents = {
			...noLiveEvents,
			raid: mockLiveEvents.raid,
		};
		expect(liveCount(raidOnly)).toBe(1);
		expect(liveCount(mockLiveEvents)).toBe(3);
	});

	test("the next legend alone shows no card", () => {
		expect(liveCount({ ...noLiveEvents, next: mockLiveEvents.next })).toBe(0);
	});
});

describe("campaignTimes", () => {
	const campaign = {
		endsAt: after(80 * HOUR),
		image: null,
		name: "New Year",
		startsAt: after(8 * HOUR),
	};

	test("counts to the start and the end, then to the end only", () => {
		expect(campaignTimes(campaign, now)).toEqual({
			ends: "Ends in 3 d 8 h",
			starts: "Starts in 8 h",
		});
		expect(campaignTimes(campaign, now + 10 * HOUR)).toEqual({
			ends: "Ends in 2 d 22 h",
			starts: null,
		});
	});

	test("no card once it is over", () => {
		expect(campaignTimes(campaign, now + 81 * HOUR)).toBeNull();
	});

	test("it is not one of the row's cards", () => {
		expect(liveCount({ ...noLiveEvents, campaign })).toBe(0);
	});
});

describe("goalShown", () => {
	test("one decimal, between 0 and 100", () => {
		expect(goalShown(20.561_862)).toBe(20.6);
		expect(goalShown(140)).toBe(100);
		expect(goalShown(-1)).toBe(0);
	});
});

describe("meta lines", () => {
	test("countLabel", () => {
		expect(countLabel(1, "player")).toBe("1 player");
		expect(countLabel(57, "player")).toBe("57 players");
		expect(countLabel(12_345, "player")).toBe("12.3K players");
	});

	test("missing parts are left out, never 'soon'", () => {
		expect(metaLine(["a", null, "b"])).toBe("a · b");
		expect(metaLine([null, null])).toBe("");
		expect(endsLine(after(2 * HOUR), now)).toBe("ends in 2 h");
		expect(endsLine(after(-MIN), now)).toBeNull();
		expect(endsLine(null, now)).toBeNull();
	});

	test("next legend", () => {
		const next = { name: "Leeroy", numeral: "V", wakesAt: after(4 * HOUR) };
		expect(nextLine(next, now)).toBe("Next legend in 4 h");
		expect(nextLine({ ...next, wakesAt: after(-MIN) }, now)).toBeNull();
		expect(nextLine(null, now)).toBeNull();
	});
});

// 00:01 UTC on 20 Dec in two zones. ICU may put a narrow space before AM/PM.
const ENDS_SINGAPORE = /^Ends Dec 20, 2026, 8:01\sAM (SGT|UTC\+8)$/u;
const ENDS_NEW_YORK = /^Ends Dec 19, 2026, 7:01\sPM EST$/u;

describe("atTitle", () => {
	test("the exact time in the player's zone, only beside a line", () => {
		const ends = after(14 * HOUR + 40 * MIN);
		expect(atTitle("Ends", ends, "Asia/Singapore", now)).toMatch(
			ENDS_SINGAPORE
		);
		expect(atTitle("Ends", ends, "America/New_York", now)).toMatch(
			ENDS_NEW_YORK
		);
		expect(atTitle("Ends", after(-MIN), "UTC", now)).toBeUndefined();
		expect(atTitle("Ends", null, "UTC", now)).toBeUndefined();
	});
});

describe("raidMeta", () => {
	const raid: LiveRaid = {
		endsAt: after(14 * HOUR + 39 * MIN),
		gamemode: "x1000",
		multiplier: 2,
		servers: 5,
	};

	test("multiplier, servers and time left", () => {
		expect(raidMeta(raid, 0, now)).toBe(
			"2X gems and XP on 5 servers · ends in 14 h 39 min"
		);
		expect(raidMeta(raid, 1, now)).toBe(
			"2X gems and XP on 1 server · ends in 14 h 39 min"
		);
	});

	test("drops the parts it does not know", () => {
		expect(raidMeta({ ...raid, endsAt: null }, 0, now)).toBe(
			"2X gems and XP on 5 servers"
		);
		expect(raidMeta({ ...raid, servers: 0 }, 0, now)).toBe(
			"2X gems and XP · ends in 14 h 39 min"
		);
		expect(raidMeta({ ...raid, multiplier: null }, 0, now)).toBe(
			"On 5 servers · ends in 14 h 39 min"
		);
		expect(
			raidMeta({ ...raid, endsAt: null, multiplier: null, servers: 0 }, 0, now)
		).toBe("");
	});
});

describe("Join servers", () => {
	const byId = (id: string) => mockServers.find((s) => s.serverId === id);

	test("the legend joins the busiest MvM server with a free seat", () => {
		// sea1 (MvM) is full, sea3 (MvM) has seats; sea4 is busier but not MvM.
		expect(legendJoinServer(mockServers, [], false)?.serverId).toBe("sea3");
	});

	test("no MvM server with a seat hides Join", () => {
		const full = mockServers.filter((s) => s.serverId !== "sea3");
		expect(legendJoinServer(full, [], true)).toBeNull();
		expect(legendJoinServer([], [], true)).toBeNull();
	});

	test("raid servers are the ones up and running the raid", () => {
		expect(raidServers(mockServers).map((s) => s.serverId)).toEqual([
			"sea1",
			"sea3",
		]);
		const down = { ...byId("sea3"), live: false } as Server;
		expect(raidServers([down])).toEqual([]);
		const older = { ...byId("sea4"), dailyRaid: undefined } as Server;
		expect(raidServers([older])).toEqual([]);
	});
});
