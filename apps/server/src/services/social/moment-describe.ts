// Headlines of a player's big moments (issue #755), part of `DESCRIBE` in
// ./system-post-describe.ts. Plain text, from the payload alone: what the
// post says is what was true when it happened.
import { coinsText } from "@hype/contracts/coinflip";
import { plainText } from "@hype/contracts/colour-codes";
import type { MomentKind } from "@hype/contracts/feed-settings";
import { titleValueText } from "@hype/contracts/titles-catalog";

import type { FoundItem } from "./item-refs";
import { DESCRIBE_MORE_MOMENT } from "./moment-describe-more";
import { DESCRIBE_SITE_MOMENT } from "./moment-describe-site";
import { manyFinds, rowsOf, someOf, who } from "./moment-words";
import { count, fmt, price } from "./post-words";
import type {
	Describe,
	DescribeContext,
	Reader,
	SystemDescription,
} from "./system-post-describe";

function rebirth({ n }: Reader, ctx: DescribeContext): SystemDescription {
	const times = n("to") - n("from");
	const credits = n("credits") > 1 ? ` and ${n("credits")}x credits` : "";
	const boost =
		n("boost") > 1 ? `, earning ${n("boost")}x career XP${credits}` : "";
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
	href: "/leaderboards/career",
	icon: "trophy",
	subtitle: "",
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

function rareDrop(r: Reader, ctx: DescribeContext): SystemDescription {
	const items = rowsOf<FoundItem>(r, "items");
	const total = Math.max(r.n("total"), items.length);
	const verb = r.s("how") === "unbox" ? "unboxed" : "found";
	const name = total === 1 && plainText(items[0]?.name);
	if (name) {
		return {
			href: "/drops",
			icon: "box",
			subtitle: `${items[0]?.quality} quality.`,
			title: `${who(ctx)} ${verb} ${name}`,
		};
	}
	return {
		href: "/drops",
		icon: "box",
		subtitle: manyFinds(items, total, ctx),
		title: `${who(ctx)} ${verb} ${count(total, "rare item")}`,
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

/** The pot: Lucky Coins, or dollars in a post from before them. */
const pot = (n: Reader["n"]): string =>
	n("coins") > 0 ? coinsText(n("coins")) : price(n("valueCents"));

function coinflipWin({ n }: Reader, ctx: DescribeContext): SystemDescription {
	const inCoins = n("coins") > 0;
	const many = n("wins") > 1;
	return {
		href:
			many || n("number") === 0
				? "/arcade/coinflips"
				: `/arcade/coinflips/${n("number")}`,
		icon: "donate",
		subtitle: many
			? `${pot(n)} won in total.`
			: `Coinflip #${fmt(n("number"))}.`,
		title: many
			? `${who(ctx)} won ${count(n("wins"), "big coinflip")}`
			: `${who(ctx)} won ${inCoins ? `${pot(n)} in a coinflip` : `a ${pot(n)} coinflip`}`,
	};
}

function jackpotWin({ n }: Reader, ctx: DescribeContext): SystemDescription {
	const inCoins = n("coins") > 0;
	const many = n("wins") > 1;
	return {
		href: many
			? "/arcade/jackpot/history"
			: `/arcade/jackpot/history#round-${n("round")}`,
		icon: "donate",
		subtitle: many
			? `${pot(n)} won in total.`
			: `Round #${fmt(n("round"))}. The chance to win was ${n("chance").toFixed(2)}%.`,
		title: many
			? `${who(ctx)} won ${count(n("wins"), "big jackpot")}`
			: `${who(ctx)} won the ${inCoins ? `jackpot of ${pot(n)}` : `${pot(n)} jackpot`}`,
	};
}

export const DESCRIBE_MOMENT: Readonly<Record<MomentKind, Describe>> = {
	...DESCRIBE_SITE_MOMENT,
	...DESCRIBE_MORE_MOMENT,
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
