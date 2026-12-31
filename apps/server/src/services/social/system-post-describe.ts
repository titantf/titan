// Display headline of a system post in the activity feed (plain text; the web
// never renders HTML from system payloads, React escapes every field).
//
// Payloads of imported legacy posts hold only what the legacy data gives
// (@hype/db/lib/legacy-post and the importer's lookups), so every part of a
// sentence that reads a payload value has a wording for the value missing:
// no "0th" safe, no "$0" pot, no blank game mode and no "#" without a number.
import { plainText } from "@hype/contracts/colour-codes";
import { INTERESTED_JOIN_PARAM } from "@hype/contracts/interested-limits";
import type { PostKind } from "@hype/db";

import { DESCRIBE_MOMENT } from "./moment-describe";
import type { PostItems } from "./post-items";
import type { PostTrade } from "./post-trades";
import { count, fmt, money, TRADE_BOARDS } from "./post-words";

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
	/** The trades of a "posted a trade" post, as cards (#1369). */
	trades?: PostTrade[];
}

export interface DescribeContext {
	actorName?: string;
	blog?: { id: string; title: string; banner: string } | null;
	/** The post's item tiles (./post-items.ts); none for a post without items. */
	items?: PostItems | null;
	patch?: { number: string; banner: string } | null;
	/** A map or a photo behind the banner (./post-pictures.ts). */
	picture?: string | null;
	postId: string;
	/** The trades it is about (./post-trades.ts); they replace its tiles. */
	trades?: PostTrade[] | null;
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

/** "#1 Ana, #2 Bo and #3 Cy", from the `top` of a payload. */
function topWords({ p }: Reader): string {
	const top = (Array.isArray(p.top) ? p.top : [])
		.map((t) => t as { name?: unknown; rank?: unknown })
		.filter((t) => typeof t.name === "string" && typeof t.rank === "number")
		.map((t) => `#${t.rank} ${t.name}`);
	const last = top.pop();
	return top.length > 0 ? `${top.join(", ")} and ${last}` : (last ?? "");
}

/** "Season 1 has ended" with its top 3. */
function seasonTop(r: Reader): SystemDescription {
	const { n, s } = r;
	const name =
		s("name") || (n("season") > 0 ? `Season ${n("season")}` : "The season");
	const list = topWords(r);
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

/** The final result of a tournament (#108) with its top 3. */
function tournamentTop(r: Reader): SystemDescription {
	const list = topWords(r);
	return {
		href: `/tournament?id=${encodeURIComponent(r.s("tournamentId"))}`,
		icon: "trophy",
		subtitle: list ? `Congratulations to ${list}.` : "See the results.",
		title: `${r.s("name") || "The tournament"} has ended`,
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
		n("bonusCents") > 0 ? `Bonus ${money(n("bonusCents"))}` : "",
	]
		.filter(Boolean)
		.join(" · ");
	return casino(
		"/arcade/breakthesafe",
		"unlock",
		`${safe()} was unlocked${winner ? ` by ${winner}` : ""}`,
		details || "The safe has been cracked."
	);
}

/** The tries on the active safe, and the bonus staff put on it (#382). */
function safeStatusDetails({ n }: Reader): string {
	const bonus =
		n("bonusCents") > 0 ? `a bonus of ${money(n("bonusCents"))}` : "";
	if (n("attempts") > 0) {
		const tries = `with a total of ${count(n("attempts"), "unlock attempt")}`;
		return bonus ? `${tries} and ${bonus}` : `${tries}.`;
	}
	return bonus ? `with ${bonus}` : "No unlock attempts yet.";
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
				? `${amount ? "for" : "with"} ${count(n("months"), "month")} of Titan+!`
				: `${amount ? "for" : "with"} Titan+!`,
		title: amount
			? `${actor} has donated ${amount}`
			: `${actor} is supporting Titan`,
	};
}

/** A party that wants players: Join goes to what it plays (#2202). */
function partyPost({ n, s }: Reader, ctx: DescribeContext): SystemDescription {
	const target = s("target");
	const name = s("partyName");
	const wanted =
		n("playersNeeded") > 0 ? count(n("playersNeeded"), "player") : "players";
	return {
		href: target
			? `/servers?${new URLSearchParams({ [INTERESTED_JOIN_PARAM]: target })}`
			: "/servers#parties",
		icon: "users",
		subtitle: target ? name : `${name} Party`.trim(),
		title: `${ctx.actorName ?? "Someone"} is looking for ${wanted} to join their party`,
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
		href: ctx.blog ? `/blog/${ctx.blog.id}` : "/blog",
		icon: "newspaper",
		subtitle: ctx.blog?.title ?? "",
		title: "A blog post was published",
	}),
	community_challenge_completed: (r) => ({
		href: "/contracts/community",
		icon: "check",
		subtitle: `${r.s("name") ? `${challengeLine(r)}. ` : ""}Everyone who contributed has been rewarded.${r.p.byPlace === true ? " Places 1 to 100 get more when the week ends." : ""}${r.s("bonus") ? ` ${r.s("bonus")}` : ""}`,
		title: "The community goal has been completed.",
	}),
	community_challenge_overtime: ({ s }) => ({
		href: "/contracts/community",
		icon: "fist",
		subtitle: `${s("name") ? `${s("name")}. ` : ""}Every point until the week ends fills the next stage, with chests for everyone who helps.`,
		title: "Overtime! The community goal goes on.",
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
	guild_contract: ({ n, s }) => {
		const medals = [
			n("gold") > 0 ? count(n("gold"), "gold medal") : "",
			n("silver") > 0 ? count(n("silver"), "silver medal") : "",
		].filter(Boolean);
		return {
			href: s("tag") ? `/guilds/${encodeURIComponent(s("tag"))}` : "/guilds",
			icon: "trophy",
			subtitle: medals.length > 0 ? `${medals.join(" and ")} this week.` : "",
			title: `${s("name") || "A guild"} finished its guild contracts`,
		};
	},
	guild_founded: ({ s }, ctx) => ({
		href: s("tag") ? `/guilds/${encodeURIComponent(s("tag"))}` : "/guilds",
		icon: "users",
		subtitle: [s("tag") ? `[${s("tag")}]` : "", s("name")]
			.filter(Boolean)
			.join(" "),
		title: `${ctx.actorName ?? "Someone"} founded a new guild`,
	}),
	guild_renamed: ({ s }) => ({
		href: s("tag") ? `/guilds/${encodeURIComponent(s("tag"))}` : "/guilds",
		icon: "users",
		subtitle: [s("tag") ? `[${s("tag")}]` : "", s("name")]
			.filter(Boolean)
			.join(" "),
		title: "A guild has a new name",
	}),
	legend_defeated: ({ s }) => ({
		href: "/return-of-the-legends",
		icon: "trophy",
		subtitle: s("winnerName") ? `Final blow: ${s("winnerName")}.` : "",
		title: `${s("legend") || "A Legend"} has fallen`,
	}),
	lfg: partyPost,
	lottery_contribution: lotteryContribution,
	lottery_status: ({ lottery, n }) =>
		casino(
			"/casino/lottery",
			"ticket",
			n("sumCents") > 0
				? `${lottery()} currently has ${money(n("sumCents"))}`
				: `${lottery()} is open`,
			n("tickets") > 0
				? `with a total of ${count(n("tickets"), "ticket")}.`
				: "No tickets have been bought yet."
		),
	lottery_winner: lotteryWinner,
	marriage: ({ s }) => ({
		href: "/leaderboards/couples",
		icon: "heart",
		subtitle: "Congratulations to the new couple!",
		title: `${s("accepterName") || "Someone"} accepted ${s("proposerName") || "someone"}'s marriage proposal`,
	}),
	mystery_box: ({ n, s }, ctx) => {
		let subtitle = "A new bundle is available.";
		if (s("name")) {
			subtitle =
				n("priceCents") > 0
					? `"${s("name")}" for ${money(n("priceCents"))}`
					: `"${s("name")}"`;
		}
		return {
			href: "/market/bundles",
			icon: "box",
			subtitle,
			title: `${s("creatorName") || ctx.actorName || "Someone"} has created a bundle`,
		};
	},
	patch: (_r, ctx) => ({
		banner: ctx.patch?.banner || undefined,
		href: ctx.patch
			? `/patches/${encodeURIComponent(ctx.patch.number)}`
			: "/updates",
		icon: "list",
		subtitle: ctx.patch ? `Titan ${ctx.patch.number}` : "",
		title: "An update is out",
	}),
	plus_donation: plusDonation,
	safe_exploded: ({ safe }, ctx) => {
		// Deterministic per post (legacy used rand(1,6) on every render).
		const seed = Number.parseInt(ctx.postId.slice(-4), 16) || 0;
		return casino(
			"/arcade/breakthesafe",
			"explode",
			`${safe()} has exploded!`,
			SAFE_EXPLODED_QUIPS[seed % SAFE_EXPLODED_QUIPS.length] ?? ""
		);
	},
	safe_new: () =>
		casino(
			"/arcade/breakthesafe",
			"bomb",
			"A new safe has arrived!",
			"Crack it open!"
		),
	safe_status: (r) => {
		const { n, safe } = r;
		return casino(
			"/arcade/breakthesafe",
			"key",
			n("potCents") > 0
				? `${safe()} currently has ${money(n("potCents"))}`
				: `${safe()} is waiting to be cracked`,
			safeStatusDetails(r)
		);
	},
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
	tournament_top: tournamentTop,
};

/** What cards of its trades change on a post: they say it all (#1369). */
function withTrades(
	payloadRaw: unknown,
	trades: PostTrade[]
): Pick<SystemDescription, "href" | "subtitle" | "trades"> {
	const [only] = trades;
	const isOne = trades.length === 1 && reader(payloadRaw).n("count") <= 1;
	const isTf2 = trades.every(
		({ href }) =>
			href.startsWith(TRADE_BOARDS.tf2) && href !== TRADE_BOARDS.titan
	);
	const board = isTf2 ? TRADE_BOARDS.tf2 : TRADE_BOARDS.titan;
	return { href: (isOne && only?.href) || board, subtitle: "", trades };
}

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
	const description = describe(reader(payloadRaw), {
		...ctx,
		actorName: ctx.actorName && plainText(ctx.actorName),
	});
	if (ctx.trades?.length) {
		return { ...description, ...withTrades(payloadRaw, ctx.trades) };
	}
	return {
		...description,
		...(ctx.items && { items: ctx.items }),
		...(ctx.picture && { banner: ctx.picture }),
	};
}
