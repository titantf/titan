// The sentence of each entry in the activity feed, for the home page of the
// website and of the phone app.
import type { ActivityItem } from "./core";
import { compactCents, compactNumber } from "./number-format";

/** The leaderboard of couples (web config/leaderboard-pages.ts COUPLES_HREF). */
const COUPLES_HREF = "/leaderboards/couples";

export interface ActivityText {
	href: string | null;
	text: string;
}

const SAFE_PATH = /^\/(?!\/)/;

const str = (value: unknown): string | null =>
	typeof value === "string" && value.trim() ? value.trim() : null;
const num = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null;

/** "#12" when the payload carries a number, else "". */
const numbered = (value: unknown): string => {
	const n = num(value);
	return n === null ? "" : ` #${compactNumber(n)}`;
};
/** " ($1,234.00 pot)" for a pot in credit cents, else "". */
const pot = (value: unknown): string => {
	const n = num(value);
	return n === null ? "" : ` (${compactCents(n)} pot)`;
};

type Describe = (
	payload: Record<string, unknown>,
	item: ActivityItem
) => ActivityText | null;

/**
 * Feed sentences per `Activity.type` (the actor's name is shown next to the
 * text). Types missing here are not rendered: an internal key such as
 * "events.daily_raid" is never shown to players.
 */
const DESCRIBE: Record<string, Describe> = {
	"calendar.published": (p) => ({
		href: null,
		text: str(p.title)
			? `New calendar post: ${str(p.title)}`
			: "New calendar post",
	}),
	"casino.giveaway.created": (p) => ({
		href: "/arcade/giveaways",
		text: str(p.title)
			? `Started a giveaway: ${str(p.title)}`
			: `Started giveaway${numbered(p.number)}`,
	}),
	"casino.lottery.contribution": () => ({
		href: "/arcade/lottery",
		text: "Added items to the lottery",
	}),
	"casino.lottery.drawn": (p, item) => ({
		href: "/arcade/lottery",
		text: item.actor
			? `Won lottery${numbered(p.number)}${pot(p.pot)}`
			: `Lottery${numbered(p.number)} drawn${pot(p.pot)}`,
	}),
	"casino.lottery.report": (p) => ({
		href: "/arcade/lottery",
		text: `Lottery${numbered(p.number)} is running${pot(p.pot)}`,
	}),
	"casino.safe.exploded": (p) => ({
		href: "/arcade/breakthesafe",
		text: `Safe${numbered(p.number)} exploded${pot(p.pot)}`,
	}),
	"casino.safe.report": (p) => ({
		href: "/arcade/breakthesafe",
		text: `Safe${numbered(p.number)} is still locked${pot(p.pot)}`,
	}),
	"casino.safe.spawned": (p) => ({
		href: "/arcade/breakthesafe",
		text: `A new safe${numbered(p.number)} appeared`,
	}),
	"casino.safe.unlocked": (p) => ({
		href: "/arcade/breakthesafe",
		text: `Cracked safe${numbered(p.number)}${pot(p.pot)}`,
	}),
	"challenges.community.completed": (p) => ({
		href: "/contracts/community",
		text: str(p.name)
			? `Community goal reached: ${str(p.name)}`
			: "Community goal reached",
	}),
	"challenges.community.overtime": (p) => ({
		href: "/contracts/community",
		text: str(p.name)
			? `Overtime for the community goal: ${str(p.name)}`
			: "The community goal is in Overtime",
	}),
	"challenges.community.started": (p) => ({
		href: "/contracts/community",
		text: str(p.name)
			? `New community goal: ${str(p.name)}`
			: "New community goal",
	}),
	"coinflip.won": (p) => ({
		href:
			num(p.number) === null
				? "/arcade/coinflips"
				: `/arcade/coinflips/${num(p.number)}`,
		text: `Won coinflip${numbered(p.number)}`,
	}),
	"events.daily_raid": (p) => ({
		href: "/raids",
		text: str(p.gamemode)
			? `Daily raid started (${str(p.gamemode)})`
			: "Daily raid started",
	}),
	"forum.thread": (p, item) => ({
		href: item.refId ? `/forum/thread/${item.refId}` : "/forum",
		text: str(p.title)
			? `Started a thread: ${str(p.title)}`
			: "Started a forum thread",
	}),
	"jackpot.won": (p) => ({
		href: "/arcade/jackpot",
		text: `Won jackpot${numbered(p.round)}`,
	}),
	"lfg.party": (p) => ({
		href: "/servers#parties",
		text: str(p.title) ? `Started a party: ${str(p.title)}` : "Started a party",
	}),
	"market.mysterybox": (p) => ({
		href: "/market",
		text: str(p.name) ? `Listed a bundle: ${str(p.name)}` : "Listed a bundle",
	}),
	"plus.purchase": () => ({ href: "/plus", text: "Joined Titan+" }),
	"social.wedding": (p) => {
		const a = str((p.proposer as { name?: unknown } | undefined)?.name);
		const b = str((p.accepter as { name?: unknown } | undefined)?.name);
		return {
			href: COUPLES_HREF,
			text: a && b ? `${a} and ${b} got married` : "A couple got married",
		};
	},
	"social.divorce": (p) => {
		const a = str((p.player as { name?: unknown } | undefined)?.name);
		const b = str((p.partner as { name?: unknown } | undefined)?.name);
		return {
			href: COUPLES_HREF,
			text: a && b ? `${a} and ${b} divorced` : "A couple divorced",
		};
	},
};

/**
 * Feed text + link for an activity, or null for a type without copy (the
 * feed hides it). A payload `title`/`message` wins for unknown types that
 * carry one, and a payload `href` (same-site path) wins over the default link.
 */
export function describeActivity(item: ActivityItem): ActivityText | null {
	const payload = item.payload ?? {};
	const described = DESCRIBE[item.type]?.(payload, item) ?? null;
	const fallback = str(payload.title) ?? str(payload.message);
	const base = described ?? (fallback ? { href: null, text: fallback } : null);
	if (!base) {
		return null;
	}
	const own = str(payload.href);
	const href = own && SAFE_PATH.test(own) ? own : base.href;
	return { href: href && SAFE_PATH.test(href) ? href : null, text: base.text };
}

/** Types the feed has copy for (tests pin that server types are covered). */
export const DESCRIBED_ACTIVITY_TYPES = Object.keys(DESCRIBE);
