// Headlines of the moments that came later (#755, #163): Unusuals, kept
// weapons, season places, purchases, and the small events that share one
// payload (NamedThings), like a forum thread. Part of `DESCRIBE_MOMENT`.
import { plainText } from "@hype/contracts/colour-codes";
import { placeText } from "@hype/contracts/season-rewards";

import type { FoundItem } from "./item-refs";
import { findNames, manyFinds, rowsOf, someOf, who } from "./moment-words";
import { count, fmt, sentence, TRADE_BOARDS } from "./post-words";
import type {
	Describe,
	DescribeContext,
	Reader,
	SystemDescription,
	SystemIcon,
} from "./system-post-describe";
import type { NamedThing } from "./system-posts";

const LEADING_THE = /^the /i;

/**
 * "Boss (Burning Flames), Boss (Sunbeams) and 2 more.": two copies of one item
 * differ in their effect, so the line names it, also where tiles show them.
 */
function withEffects(
	items: readonly Partial<FoundItem & { effect: string }>[],
	total: number
): string {
	const named = items.map(({ effect, name, ...item }) => ({
		...item,
		name: effect && name ? `${plainText(name)} (${effect})` : (name ?? ""),
	}));
	const names = findNames(named, total);
	return names ? `${names}.` : "";
}

function unusualDrop(r: Reader, ctx: DescribeContext): SystemDescription {
	const items = rowsOf<FoundItem & { effect: string }>(r, "items");
	const total = Math.max(r.n("total"), items.length);
	const verb = r.s("how") === "unbox" ? "unboxed" : "found";
	const [first] = items;
	const name = total === 1 && plainText(first?.name).replace(LEADING_THE, "");
	return {
		href: "/drops",
		icon: "box",
		...(name
			? {
					subtitle: first?.effect ? `Effect: ${first.effect}.` : "",
					title: `${who(ctx)} ${verb} an Unusual ${name}`,
				}
			: {
					subtitle: withEffects(items, total),
					title: `${who(ctx)} ${verb} ${count(total, "Unusual item")}`,
				}),
	};
}

const WEAPON_FROM: Readonly<Record<string, string>> = {
	giant: "Taken from a giant robot.",
	legend: "Taken from a Legend.",
};

function weaponKept(r: Reader, ctx: DescribeContext): SystemDescription {
	const items = rowsOf<FoundItem & { source: string }>(r, "items");
	const total = Math.max(r.n("total"), items.length);
	const [first] = items;
	const name = total === 1 && plainText(first?.name);
	return {
		href: "/drops",
		icon: "fist",
		...(name
			? {
					subtitle: WEAPON_FROM[first?.source ?? ""] ?? "",
					title: `${who(ctx)} kept ${name}`,
				}
			: {
					subtitle: manyFinds(items, total, ctx),
					title: `${who(ctx)} kept ${count(total, "rare weapon")}`,
				}),
	};
}

const seasonPlace: Describe = ({ n, s }, ctx) => {
	const season =
		s("name") || (n("season") > 0 ? `season ${n("season")}` : "the season");
	return {
		href:
			n("season") > 0
				? `/leaderboards/seasons?season=${n("season")}`
				: "/leaderboards/seasons",
		icon: "trophy",
		subtitle: "",
		title:
			n("rank") > 0
				? `${who(ctx)} finished ${placeText(n("rank"))} in ${season}`
				: `${who(ctx)} finished in the top 3 of ${season}`,
	};
};

const BOUGHT: Readonly<Record<string, string>> = {
	"exp-pack": "an XP pack",
	giftcard: "a gift card",
};

const bigPurchase: Describe = ({ n, s }, ctx) => ({
	href: "/shop",
	icon: "donate",
	subtitle: "Thank you for supporting Titan!",
	title:
		n("count") > 1
			? `${who(ctx)} made ${fmt(n("count"))} large purchases`
			: `${who(ctx)} bought ${BOUGHT[s("what")] ?? "something big"}`,
});

/** One kind of small event: its words for one and for many, and its pages. */
export interface Things {
	/** The page of one, from its id; the list when it has none. */
	href?: (id: string, thing: Partial<NamedThing>) => string;
	icon: SystemIcon;
	list: string;
	many: (times: string) => string;
	/** Tiles do not say it all: the names always stand under the headline. */
	named?: true;
	/** What to call one, when its stored name does not say it. */
	nameOf?: (thing: Partial<NamedThing>) => string | undefined;
	one: string;
	/** The headline of one event with one name, with that name in it. */
	oneOf?: (name: string) => string;
}

/** "Ana posted 3 trades" with the names under it, unless tiles show them. */
export const things =
	({ href, icon, list, many, named, nameOf, one, oneOf }: Things): Describe =>
	(r, ctx) => {
		const rows = rowsOf<NamedThing>(r, "things");
		const all = rows.flatMap(
			(thing) => plainText(nameOf ? nameOf(thing) : thing.name) || []
		);
		const total = Math.max(r.n("total"), all.length);
		const times = r.n("count");
		const only = oneOf && times <= 1 && total === 1 ? all[0] : undefined;
		const told =
			!named &&
			ctx.items &&
			rows.every(({ itemId, serial }) => itemId || serial);
		const names = told || only ? [] : all;
		const single = only && oneOf ? oneOf(only) : one;
		const [first] = rows;
		const id = (times <= 1 && first?.id) || "";
		return {
			href: id && href ? href(encodeURIComponent(id), first ?? {}) : list,
			icon,
			subtitle: names.length > 0 ? sentence(someOf(names, total)) : "",
			title: `${who(ctx)} ${times > 1 ? many(fmt(times)) : single}`,
		};
	};

export const DESCRIBE_SITE_MOMENT = {
	big_purchase: bigPurchase,
	contract_done: things({
		icon: "check",
		list: "/contracts",
		many: (times) => `finished ${times} class contracts`,
		one: "finished a class contract",
	}),
	flair_unlocked: things({
		icon: "unlock",
		list: "/settings/customization",
		many: (times) => `unlocked new flair ${times} times`,
		one: "unlocked new flair",
	}),
	loadout_shared: things({
		href: (id) => `/loadout/shared/${id}`,
		icon: "list",
		list: "/loadout?loadouts=browse",
		many: (times) => `shared ${times} loadouts`,
		one: "shared a loadout",
	}),
	pack_done: things({
		icon: "check",
		list: "/contracts/campaign",
		many: (times) => `finished ${times} challenge packs`,
		one: "finished a challenge pack",
	}),
	season_place: seasonPlace,
	thread_new: things({
		href: (id) => `/forum/thread/${id}`,
		icon: "newspaper",
		list: "/forum",
		many: (times) => `started ${times} forum threads`,
		one: "started a forum thread",
	}),
	trade_posted: things({
		href: (id, { tf2 }) => (tf2 ? `/outpost/${id}` : `/market/posts/${id}`),
		icon: "box",
		list: TRADE_BOARDS.titan,
		many: (times) => `posted ${times} trades`,
		one: "posted a trade",
	}),
	trade_sold: things({
		href: (id) => `/market/posts/${id}`,
		icon: "box",
		list: TRADE_BOARDS.titan,
		many: (times) => `completed ${times} trades`,
		one: "completed a trade",
	}),
	unusual_drop: unusualDrop,
	vote_accepted: things({
		href: (id) => `/forum/votes/${id}`,
		icon: "check",
		list: "/forum/votes",
		many: (times) => `got ${times} votes accepted`,
		one: "got a vote accepted",
	}),
	weapon_kept: weaponKept,
	workshop_accepted: things({
		href: (id) => `/workshop/${id}`,
		icon: "check",
		list: "/workshop",
		many: (times) => `got ${times} workshop items accepted`,
		one: "got a workshop item accepted",
	}),
} satisfies Readonly<Record<string, Describe>>;
