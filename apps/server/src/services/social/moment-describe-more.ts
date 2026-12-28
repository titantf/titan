// Headlines of the newest moments (#1739): missions, milestones, the seasonal
// events, finished sets and the two days of the year. Part of
// `DESCRIBE_MOMENT`.
import { plainText } from "@hype/contracts/colour-codes";
import { missionWithMap, playedMapName } from "@hype/contracts/map-names";
import { placeText } from "@hype/contracts/season-rewards";

import { things } from "./moment-describe-site";
import { rowsOf, someOf, who } from "./moment-words";
import { count, fmt } from "./post-words";
import type { Describe } from "./system-post-describe";
import type { NamedThing } from "./system-posts";

/** The profile a post links to; `fallback` for a post without one. */
const profileOf = (steamId: string, fallback: string) =>
	steamId ? `/u/${steamId}` : fallback;

export const DESCRIBE_MORE_MOMENT = {
	advent_done: ({ n }, ctx) => ({
		href: "/advent",
		icon: "gift",
		subtitle: "Not a day missed.",
		title: `${who(ctx)} finished the ${n("year") > 0 ? `${n("year")} ` : ""}advent calendar`,
	}),
	anniversary: ({ n, s }, ctx) => {
		const partner = plainText(s("partnerName"));
		return {
			href: "/leaderboards/couples",
			icon: "heart",
			subtitle: "Happy anniversary!",
			title:
				partner && n("years") > 0
					? `${who(ctx)} and ${partner} have been married for ${count(n("years"), "year")}`
					: `${who(ctx)} has a wedding anniversary`,
		};
	},
	birthday: ({ s }, ctx) => ({
		href: profileOf(s("steamId"), "/feed"),
		icon: "gift",
		subtitle: "Happy birthday!",
		title: `${who(ctx)} is celebrating a birthday`,
	}),
	bounty_head: things({
		icon: "trophy",
		list: "/leaderboards/bounties",
		many: (times) => `collected ${times} bounties`,
		named: true,
		one: "collected a bounty",
		oneOf: (name) => `collected the bounty on ${name}`,
	}),
	card_set_done: things({
		icon: "check",
		list: "/inventory/cards",
		many: (times) => `finished ${times} card sets`,
		named: true,
		one: "finished a card set",
	}),
	climb_best: ({ n }, ctx) => ({
		href: "/arcade/climb",
		icon: "trophy",
		subtitle: "A new personal best.",
		title:
			n("floor") > 0
				? `${who(ctx)} reached floor ${fmt(n("floor"))} of the Climb`
				: `${who(ctx)} set a new best in the Climb`,
	}),
	collection_done: things({
		icon: "check",
		list: "/collection",
		many: (times) => `completed ${times} sections of the collection book`,
		named: true,
		one: "completed a section of the collection book",
		oneOf: (name) => `completed ${name} in the collection book`,
	}),
	community_place: ({ n }, ctx) => ({
		href: "/contracts/community",
		icon: "trophy",
		subtitle: n("week") > 0 ? `Week ${n("week")}.` : "",
		title:
			n("rank") > 0
				? `${who(ctx)} finished ${placeText(n("rank"))} in the community goal`
				: `${who(ctx)} finished in the top 3 of the community goal`,
	}),
	item_crafted: things({
		icon: "unlock",
		list: "/chemistry",
		many: (times) => `crafted ${times} items in the lab`,
		one: "crafted an item in the lab",
	}),
	// Medals are counted one by one: a season end gives several at once.
	medal_earned: (r, ctx) => {
		const rows = rowsOf<NamedThing>(r, "things");
		const names = rows.flatMap(({ name }) => plainText(name) || []);
		const total = Math.max(r.n("total"), names.length);
		return {
			href: "/inventory/medals",
			icon: "trophy",
			subtitle: names.length > 0 ? `${someOf(names, total)}.` : "",
			title: `${who(ctx)} earned ${total > 1 ? `${fmt(total)} medals` : "a medal"}`,
		};
	},
	mission_done: things({
		href: (id) => `/missions/${id}`,
		icon: "check",
		list: "/missions",
		many: (times) => `finished ${times} new missions`,
		named: true,
		// A post from before #2093 kept a map's own mission as "Default".
		nameOf: ({ map, name }) =>
			map && name
				? missionWithMap({
						map,
						name: name === "Default" ? playedMapName(map) : name,
					})
				: name,
		one: "finished a mission for the first time",
		oneOf: (name) => `finished ${name} for the first time`,
	}),
	playtime: ({ n }, ctx) => ({
		href: "/leaderboards/playtime",
		icon: "trophy",
		subtitle: "",
		title:
			n("hours") > 0
				? `${who(ctx)} has played for ${count(n("hours"), "hour")}`
				: `${who(ctx)} reached a playtime milestone`,
	}),
	reputation: ({ n, s }, ctx) => ({
		href: profileOf(s("steamId"), "/market"),
		icon: "check",
		subtitle: "Rated by the players they traded with.",
		title:
			n("count") > 0
				? `${who(ctx)} has ${count(n("count"), "good trade rating")}`
				: `${who(ctx)} has many good trade ratings`,
	}),
	santa_opened: things({
		icon: "gift",
		list: "/secret-santa",
		many: (times) => `opened ${times} Secret Santa gifts`,
		one: "opened a Secret Santa gift",
	}),
	screenshot_shared: things({
		href: (id) => `/weare?photo=${id}`,
		icon: "newspaper",
		list: "/weare",
		many: (times) => `has ${times} new screenshots on the wall`,
		named: true,
		one: "has a new screenshot on the wall",
	}),
} satisfies Readonly<Record<string, Describe>>;
