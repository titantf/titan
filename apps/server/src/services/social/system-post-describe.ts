// Display headline of a system post in the activity feed (plain text; the web
// never renders HTML from system payloads, React escapes every field).
//
// Payloads of imported legacy posts hold only what the legacy data gives
// (@hype/db/lib/legacy-post and the importer's lookups), so every part of a
// sentence that reads a payload value has a wording for the value missing:
// no "0th" safe, no "$0" pot, no blank game mode and no "#" without a number.
import type { PostKind } from "@hype/db";

import { DESCRIBE_MOMENT } from "./moment-describe";
import type { PostItems } from "./post-items";
import { count, fmt, money } from "./post-words";

/** Ordinal suffix (legacy `ordinal()`): 1st, 2nd, 3rd, 11th... */
export function ordinal(n: number): string {
	const mod100 = n % 100;
	if (mod100 >= 11 && mod100 <= 13) {
		return `${n}th`;
	}
	const ends = ["th", "st", "nd", "rd", "th", "th", "th", "th", "th", "th"];
	return `${n}${ends[n % 10]}`;
}

const sgd = (amount: number) =>
	`S$${amount.toLocaleString("en-US", {
		maximumFractionDigits: 2,
		minimumFractionDigits: 2,
	})}`;
/** Real money in minor units with an ISO currency (Polar / Titan+ purchases). */
const realMoney = (cents: number, currency: string) =>
	`${currency.toUpperCase()} ${(cents / 100).toLocaleString("en-US", {
		maximumFractionDigits: 2,
		minimumFractionDigits: 2,
	})}`;

/** Legacy random quips for an exploded safe (cosmetic only). */
export const SAFE_EXPLODED_QUIPS = [
	"Can we have some Fs in the chat?",
	"RIP.",
	"RIP Monies.",
	"This is so sad, can we hit 100 likes?",
	"Press F to pay respects.",
	"It was impossible anyway.",
] as const;

export type SystemIcon =
	| "users"
	| "raid"
	| "bomb"
	| "unlock"
	| "explode"
	| "key"
	| "ticket"
	| "newspaper"
	| "list"
	| "gift"
	| "heart"
	| "box"
	| "plus"
	| "donate"
	| "fist"
	| "check"
	| "trophy";

export interface SystemDescription {
	/** Background image (blog / patch banners). */
	banner?: string;
	href: string;
	icon: SystemIcon;
	/** The items the post is about, drawn as tiles under it (#840). */
	items?: PostItems;
	subtitle: string;
	title: string;
}

export interface DescribeContext {
	actorName?: string;
	blog?: { id: string; title: string; banner: string } | null;
	/** The post's item tiles (./post-items.ts); none for a post without items. */
	items?: PostItems | null;
	patch?: { number: string; banner: string } | null;
	postId: string;
}

/** Typed reads of a payload: a missing or mistyped value reads as "" / 0. */
function reader(payloadRaw: unknown) {
	const p = (payloadRaw ?? {}) as Record<string, unknown>;
	const s = (key: string) =>
		typeof p[key] === "string" ? (p[key] as string) : "";
	const n = (key: string) =>
		typeof p[key] === "number" ? (p[key] as number) : 0;
	/** "The 3rd safe" or "A safe" when the number is unknown. */
	const safe = () =>
		n("safeNumber") > 0 ? `The ${ordinal(n("safeNumber"))} safe` : "A safe";
	/** "Lottery #42" or "The lottery" when the id is unknown. */
	const lottery = () =>
		s("lotteryId") ? `Lottery #${s("lotteryId")}` : "The lottery";
	return { lottery, n, p, s, safe };
}

export type Reader = ReturnType<typeof reader>;

/** "Season 1 has ended" with its top 3 ("#1 Ana, #2 Bo and #3 Cy"). */
function seasonTop({ n, p, s }: Reader): SystemDescription {
	const name =
		s("name") || (n("season") > 0 ? `Season ${n("season")}` : "The season");
	const top = (Array.isArray(p.top) ? p.top : [])
		.map((t) => t as { name?: unknown; rank?: unknown })
		.filter((t) => typeof t.name === "string" && typeof t.rank === "number")
		.map((t) => `#${t.rank} ${t.name}`);
	const last = top.pop();
	const list = top.length > 0 ? `${top.join(", ")} and ${last}` : (last ?? "");
	return {
		href:
			n("season") > 0
				? `/leaderboards/seasons?season=${n("season")}`
				: "/leaderboards/seasons",
		icon: "trophy",
		subtitle: list
			? `Congratulations to ${list}. The top 100 have been rewarded.`
			: "The top 100 have been rewarded.",
		title: `${name} has ended`,
	};
}
export type Describe = (r: Reader, ctx: DescribeContext) => SystemDescription;

const casino = (
	href: string,
	icon: SystemIcon,
	title: string,
	subtitle: string
): SystemDescription => ({ href, icon, subtitle, title });

function safeUnlocked({ n, s, safe }: Reader): SystemDescription {
	const winner = s("winnerName");
	const details = [
		s("code") ? `Code ${s("code").padStart(4, "0")}` : "",
		n("potCents") > 0 ? `Pot ${money(n("potCents"))}` : "",
	]
		.filter(Boolean)
		.join(" · ");
	return casino(
		"/casino/breakthesafe",
		"unlock",
		`${safe()} was unlocked${winner ? ` by ${winner}` : ""}`,
		details || "The safe has been cracked."
	);
}

function lotteryWinner({ lottery, n, p, s }: Reader): SystemDescription {
	const lotteryName = lottery();
	if (p.winnerSteamId || p.won === true) {
		const winner = s("winnerName") || "Someone";
		return casino(
			"/casino/lottery",
			"ticket",
			n("sumCents") > 0
				? `${winner} has won ${money(n("sumCents"))} from ${lotteryName}`
				: `${winner} has won ${lotteryName}`,
			n("ticket") > 0
				? `with ticket number ${fmt(n("ticket"))}!`
				: "Congratulations to the winner!"
		);
	}
	// Legacy wording: "Nobody has won Lottery 42" (no "#").
	const name = s("lotteryId") ? `Lottery ${s("lotteryId")}` : "the lottery";
	return n("sumCents") > 0
		? casino(
				"/casino/lottery",
				"ticket",
				`Nobody has won ${name} that is worth ${money(n("sumCents"))}!`,
				"The current pool of items has been carried over to the next lottery."
			)
		: casino(
				"/casino/lottery",
				"ticket",
				`Nobody has won ${name}.`,
				"The lottery pool was empty."
			);
}

function plusDonation({ n, p, s }: Reader, ctx: DescribeContext) {
	const actor = ctx.actorName ?? "Someone";
	let amount = "";
	if (typeof p.amountCents === "number" && p.amountCents > 0) {
		amount = realMoney(n("amountCents"), s("currency") || "SGD");
	} else if (n("amountSgd") > 0) {
		amount = sgd(n("amountSgd"));
	}
	return {
		href: "/plus",
		icon: "plus" as const,
		subtitle:
			n("months") > 0
				? `for ${count(n("months"), "month")} of Titan+!`
				: "for Titan+!",
		title: amount
			? `${actor} has donated ${amount}`
			: `${actor} has donated to Titan+`,
	};
}

function lotteryContribution({ n, p }: Reader, ctx: DescribeContext) {
	const actor = ctx.actorName ?? "Someone";
	let value = "";
	if (typeof p.valueCents === "number" && p.valueCents > 0) {
		value = money(n("valueCents"));
	} else if (n("valueSgd") > 0) {
		value = sgd(n("valueSgd"));
	}
	return casino(
		"/casino/lottery",
		"donate",
		n("items") > 0
			? `${actor} has contributed ${count(n("items"), "item")}`
			: `${actor} has contributed items`,
		value ? `worth ${value} to this week's lottery.` : "to this week's lottery."
	);
}

/** "Name (120/500)", or the name alone when the goal is unknown. */
const challengeLine = ({ n, s }: Reader) =>
	n("points") > 0
		? `${s("name")} (${fmt(n("progress"))}/${fmt(n("points"))})`
		: s("name");

const DESCRIBE: Partial<Record<PostKind, Describe>> = {
	...DESCRIBE_MOMENT,
	blog: (_r, ctx) => ({
		banner: ctx.blog?.banner || undefined,
		href: ctx.blog ? `/blog/${ctx.blog.id}` : "/updates?type=blog",
		icon: "newspaper",
		subtitle: ctx.blog?.title ?? "",
		title: "A blog post was published",
	}),
	community_challenge_completed: (r) => ({
		href: "/contracts/community",
		icon: "check",
		subtitle: `${r.s("name") ? `${challengeLine(r)}. ` : ""}Everyone who contributed has been rewarded.${r.p.byPlace === true ? " Places 1 to 100 get more when the week ends." : ""}`,
		title: "The community goal has been completed.",
	}),
	community_challenge_started: (r) => ({
		href: "/contracts/community",
		icon: "fist",
		subtitle: r.s("name") ? challengeLine(r) : "",
		title: "A new community goal has started.",
	}),
	// The raid's own page, which is always there; it links on to the server
	// list while that is open.
	daily_raid: ({ s }) => ({
		href: "/raids",
		icon: "raid",
		subtitle: s("gamemode")
			? `Play on ${s("gamemode")} servers for a boost in gems and experience points!`
			: "Play for a boost in gems and experience points!",
		title: "A new daily raid started",
	}),
	giveaway: ({ s }, ctx) => ({
		href: s("giveawayId")
			? `/casino/giveaways/${s("giveawayId")}`
			: "/casino/giveaways",
		icon: "gift",
		subtitle: s("title"),
		title: `${s("hostName") || ctx.actorName || "Someone"} is hosting a new giveaway`,
	}),
	guild_founded: ({ s }, ctx) => ({
		href: s("tag") ? `/guilds/${encodeURIComponent(s("tag"))}` : "/guilds",
		icon: "users",
		subtitle: [s("tag") ? `[${s("tag")}]` : "", s("name")]
			.filter(Boolean)
			.join(" "),
		title: `${ctx.actorName ?? "Someone"} founded a new guild`,
	}),
	lfg: ({ n, s }, ctx) => ({
		href: "/servers/parties",
		icon: "users",
		subtitle: s("partyName") ? `${s("partyName")} Party` : "Party",
		title:
			n("playersNeeded") > 0
				? `${ctx.actorName ?? "Someone"} is looking for ${fmt(n("playersNeeded"))} players to join their party`
				: `${ctx.actorName ?? "Someone"} is looking for players to join their party`,
	}),
	lottery_contribution: lotteryContribution,
	lottery_status: ({ lottery, n }) =>
		casino(
			"/casino/lottery",
			"ticket",
			n("sumCents") > 0
				? `${lottery()} currently has ${money(n("sumCents"))}`
				: `${lottery()} is open`,
			n("tickets") > 0
				? `with a total of ${fmt(n("tickets"))} tickets.`
				: "No tickets have been bought yet."
		),
	lottery_winner: lotteryWinner,
	marriage: ({ s }) => ({
		href: "/leaderboards?tab=couples",
		icon: "heart",
		subtitle: "Congratulations to the new couple!",
		title: `${s("accepterName") || "Someone"} accepted ${s("proposerName") || "someone"}'s marriage proposal`,
	}),
	mystery_box: ({ n, s }, ctx) => {
		let subtitle = "A new mystery box is available.";
		if (s("name")) {
			subtitle =
				n("priceCents") > 0
					? `"${s("name")}" for ${money(n("priceCents"))}`
					: `"${s("name")}"`;
		}
		return {
			href: "/market",
			icon: "box",
			subtitle,
			title: `${s("creatorName") || ctx.actorName || "Someone"} has created a mystery box`,
		};
	},
	patch: (_r, ctx) => ({
		banner: ctx.patch?.banner || undefined,
		href: ctx.patch
			? `/patches/${encodeURIComponent(ctx.patch.number)}`
			: "/updates?type=patch",
		icon: "list",
		subtitle: ctx.patch ? `Patch ${ctx.patch.number}` : "",
		title: "A patch note has released",
	}),
	plus_donation: plusDonation,
	safe_exploded: ({ safe }, ctx) => {
		// Deterministic per post (legacy used rand(1,6) on every render).
		const seed = Number.parseInt(ctx.postId.slice(-4), 16) || 0;
		return casino(
			"/casino/breakthesafe",
			"explode",
			`${safe()} has exploded!`,
			SAFE_EXPLODED_QUIPS[seed % SAFE_EXPLODED_QUIPS.length] ?? ""
		);
	},
	safe_new: () =>
		casino(
			"/casino/breakthesafe",
			"bomb",
			"A new safe has arrived!",
			"Crack it open!"
		),
	safe_status: ({ n, safe }) =>
		casino(
			"/casino/breakthesafe",
			"key",
			n("potCents") > 0
				? `${safe()} currently has ${money(n("potCents"))}`
				: `${safe()} is waiting to be cracked`,
			n("attempts") > 0
				? `with a total of ${fmt(n("attempts"))} unlock attempts.`
				: "No unlock attempts yet."
		),
	safe_unlocked: safeUnlocked,
	season_top: seasonTop,
	secret_santa: ({ n }) => ({
		href: "/secret-santa",
		icon: "gift",
		subtitle:
			"Put a gift in to join. You are matched with another player, and gifts open on Christmas Day.",
		title:
			n("year") > 0
				? `Secret Santa ${n("year")} is open`
				: "Secret Santa is open",
	}),
};

/** Display headline for a system post (plain text; never HTML). */
export function describeSystemPost(
	kind: PostKind,
	payloadRaw: unknown,
	ctx: DescribeContext
): SystemDescription | null {
	const describe = DESCRIBE[kind];
	if (!describe) {
		return null;
	}
	const description = describe(reader(payloadRaw), ctx);
	return ctx.items ? { ...description, items: ctx.items } : description;
}
