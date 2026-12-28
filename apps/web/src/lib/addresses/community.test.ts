/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { cleanAddress } from "../clean-addresses";

/** Where `/path?query` leads now; null when it is no old address. */
const moved = (address: string) => {
	const { pathname, search } = new URL(address, "https://titan.tf");
	return cleanAddress(pathname, search);
};

const MOVED: readonly (readonly [string, string])[] = [
	["/updates?type=blog", "/blog"],
	["/updates?type=patch", "/updates"],
	["/updates?type=event", "/events"],
	[
		"/updates?q=medic&type=patch&year=2017&page=2",
		"/updates?q=medic&year=2017&page=2",
	],
	["/updates?type=nothing&year=2017", "/updates?year=2017"],
	["/forum/votes?scope=mine", "/forum/votes/mine"],
	["/forum/votes?scope=all&search=map", "/forum/votes?search=map"],
	["/workshop?scope=mine", "/workshop/mine"],
	[
		"/workshop?types=Map&scope=mine&sort=top",
		"/workshop/mine?types=Map&sort=top",
	],
	["/workshop/collections?scope=mine", "/workshop/collections/mine"],
	[
		"/workshop/collections?scope=mine&sort=new",
		"/workshop/collections/mine?sort=new",
	],
	["/workshop/favourites?tab=collections", "/workshop/favourites/collections"],
	["/workshop/favourites?tab=submissions", "/workshop/favourites"],
	["/events?view=past", "/events/past"],
	["/events?view=past&type=mvm&going=1", "/events/past?type=mvm&going=1"],
	["/events?view=upcoming", "/events"],
	["/titles?tab=weekly", "/titles/weekly"],
	["/titles?tab=daily", "/titles"],
	["/forum?feed=trending", "/forum/trending"],
	["/forum?feed=new", "/forum/latest"],
	["/forum?feed=nothing", "/forum"],
	[
		"/forum?feed=search&q=medic&sort=newest&date=week",
		"/forum/search?q=medic&sort=newest&date=week",
	],
	["/forum/category/7?feed=solved", "/forum/category/7/solved"],
	["/forum/category/7?feed=overview", "/forum/category/7"],
	[
		"/leaderboards/missions?mission=mvm_coaltown&team=1&x1000=1",
		"/leaderboards/missions/mvm_coaltown?team=1&x1000=1",
	],
	["/arcade/lottery?round=57", "/arcade/lottery/history?q=%2357"],
	["/servers?region=asia", "/servers/asia"],
	["/servers?region=mars&connect=1.2.3.4", "/servers?connect=1.2.3.4"],
];

/** Real filters, sorting, search and paging: these stay as they are. */
const KEPT = [
	"/updates",
	"/updates?year=2017&q=medic&page=2",
	"/updates?type=fix&year=2026",
	"/forum/votes?search=map",
	"/workshop?scope=favourites",
	"/workshop?scope=mine%2Cothers&types=Map",
	"/workshop/collections?by=76561198000000000&sort=new",
	"/events?type=mvm&going=1",
	"/titles",
	"/forum/search?q=medic",
	"/forum/new?feed=trending",
	"/forum/thread/7?feed=trending",
	"/leaderboards/missions?map=mvm_coaltown",
	"/arcade/lottery",
	"/arcade/lottery?round=now",
	"/servers?favourites=1",
];

describe("old community addresses", () => {
	test.each(MOVED)("%s is %s, in one step", (from, to) => {
		expect(moved(from)).toBe(to);
		expect(moved(to)).toBeNull();
	});

	test.each(KEPT)("%s stays", (address) => {
		expect(moved(address)).toBeNull();
	});
});
