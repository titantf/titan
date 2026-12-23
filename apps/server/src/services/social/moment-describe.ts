// Headlines of a player's big moments (issue #755), part of `DESCRIBE` in
// ./system-post-describe.ts. Plain text, from the payload alone: what the
// post says is what was true when it happened.
import type { MomentKind } from "@hype/contracts/feed-settings";
import { titleValueText } from "@hype/contracts/titles-catalog";

import { count, fmt, listed, price } from "./post-words";
import type {
	Describe,
	DescribeContext,
	Reader,
	SystemDescription,
} from "./system-post-describe";

/** Names a line spells out before it says "and 3 more". */
const NAMES_MAX = 4;

const who = (ctx: DescribeContext) => ctx.actorName ?? "Someone";

/** The rows of a payload list; anything else reads as none. */
const rowsOf = <T>({ p }: Reader, key: string): Partial<T>[] =>
	Array.isArray(p[key]) ? (p[key] as Partial<T>[]) : [];

/** "Ana, Bo and Cy", or "Ana, Bo, Cy, Di and 3 more" of `total`. */
function someOf(names: readonly string[], total = names.length): string {
	const shown = names.slice(0, NAMES_MAX);
	const more = total - shown.length;
	return listed(more > 0 ? [...shown, `${fmt(more)} more`] : shown);
}

function rebirth({ n }: Reader, ctx: DescribeContext): SystemDescription {
	const times = n("to") - n("from");
	const boost = n("boost") > 1 ? `, earning ${n("boost")}x career XP` : "";
	return {
		href: "/rebirth",
		icon: "trophy",
		subtitle: `Now Rebirth ${fmt(n("to"))}${boost}.`,
		title:
			times > 1
				? `${who(ctx)} was reborn ${fmt(times)} times`
				: `${who(ctx)} was reborn`,
	};
}

const levelUp: Describe = ({ n }, ctx) => ({
	href: "/leaderboards",
	icon: "trophy",
	subtitle:
		n("rebirths") > 0
			? `On the way up again after Rebirth ${fmt(n("rebirths"))}.`
			: "",
	title: `${who(ctx)} reached level ${fmt(n("level"))}`,
});

const battlepassDone: Describe = ({ n, s }, ctx) => ({
	href: s("slug")
		? `/battlepass/${encodeURIComponent(s("slug"))}`
		: "/battlepass",
	icon: "ticket",
	subtitle: n("level") > 0 ? `All ${count(n("level"), "level")} done.` : "",
	title: `${who(ctx)} finished the ${s("name") || "current"} battle pass`,
});

interface Goal {
	goal: number;
	item: string;
	stat: string;
}

const GOAL_NOUN: Readonly<Record<string, string>> = {
	assists: "assist",
	deaths: "death",
	kills: "kill",
	roundsWon: "round win",
};

function achievement(r: Reader, ctx: DescribeContext): SystemDescription {
	const goals = rowsOf<Goal>(r, "goals");
	const reached = goals.map((goal) =>
		count(goal.goal ?? 0, GOAL_NOUN[goal.stat ?? ""] ?? "point")
	);
	const items = goals.flatMap((goal) => goal.item || []);
	return {
		href: "/settings/customization",
		icon: "check",
		subtitle: items.length > 0 ? `Unlocks ${someOf(items)}.` : "",
		title: `${who(ctx)} reached ${someOf(reached)}`,
	};
}

interface WonTitle {
	id: string;
	name: string;
	value: number;
}

const capital = (text: string) =>
	`${text.charAt(0).toUpperCase()}${text.slice(1)}`;

function titleWon(r: Reader, ctx: DescribeContext): SystemDescription {
	const titles = rowsOf<WonTitle>(r, "titles");
	const names = titles.flatMap((title) => title.name || []);
	const [first] = titles;
	const one = titles.length === 1 && first;
	return {
		href: "/titles",
		icon: "trophy",
		subtitle: one
			? `${capital(titleValueText(one.id ?? "", one.value ?? 0))}.`
			: `${someOf(names)}.`,
		title: one
			? `${who(ctx)} won the title ${one.name}`
			: `${who(ctx)} won ${count(titles.length, "title")}`,
	};
}

interface FoundItem {
	name: string;
	quality: string;
}

function rareDrop(r: Reader, ctx: DescribeContext): SystemDescription {
	const items = rowsOf<FoundItem>(r, "items");
	const names = items.flatMap((item) => item.name || []);
	const total = Math.max(r.n("total"), items.length);
	const verb = r.s("how") === "unbox" ? "unboxed" : "found";
	const one = total === 1 && names[0];
	return {
		href: "/drops",
		icon: "box",
		subtitle: one
			? `${items[0]?.quality} quality.`
			: `${someOf(names, total)}.`,
		title: one
			? `${who(ctx)} ${verb} ${names[0]}`
			: `${who(ctx)} ${verb} ${count(total, "rare item")}`,
	};
}

const guild =
	(what: string): Describe =>
	({ s }, ctx) => ({
		href: s("tag") ? `/guilds/${encodeURIComponent(s("tag"))}` : "/guilds",
		icon: "users",
		subtitle: [s("tag") ? `[${s("tag")}]` : "", s("name")]
			.filter(Boolean)
			.join(" "),
		title: `${who(ctx)} ${what}`,
	});

function coinflipWin({ n }: Reader, ctx: DescribeContext): SystemDescription {
	const many = n("wins") > 1;
	return {
		href:
			many || n("number") === 0
				? "/casino/coinflips"
				: `/casino/coinflips/${n("number")}`,
		icon: "donate",
		subtitle: many
			? `${price(n("valueCents"))} won in total.`
			: `Coinflip #${fmt(n("number"))}.`,
		title: many
			? `${who(ctx)} won ${count(n("wins"), "big coinflip")}`
			: `${who(ctx)} won a ${price(n("valueCents"))} coinflip`,
	};
}

function jackpotWin({ n }: Reader, ctx: DescribeContext): SystemDescription {
	const many = n("wins") > 1;
	return {
		href: many
			? "/casino/jackpot/history"
			: `/casino/jackpot/history#round-${n("round")}`,
		icon: "donate",
		subtitle: many
			? `${price(n("valueCents"))} won in total.`
			: `Round #${fmt(n("round"))}. The chance to win was ${n("chance").toFixed(2)}%.`,
		title: many
			? `${who(ctx)} won ${count(n("wins"), "big jackpot")}`
			: `${who(ctx)} won the ${price(n("valueCents"))} jackpot`,
	};
}

export const DESCRIBE_MOMENT: Readonly<Record<MomentKind, Describe>> = {
	achievement,
	battlepass_done: battlepassDone,
	coinflip_win: coinflipWin,
	guild_joined: guild("joined a guild"),
	guild_owner: guild("now leads a guild"),
	jackpot_win: jackpotWin,
	level_up: levelUp,
	rare_drop: rareDrop,
	rebirth,
	title_won: titleWon,
};
