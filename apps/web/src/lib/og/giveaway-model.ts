/**
 * The share card and search text of a giveaway (#435): the prizes, the host,
 * the entries, and when it ends (in UTC: a card is the same for everyone) or
 * who won. Pure; load-arcade.ts reads the data.
 */
import type { CasinoItem, GiveawayDetail } from "@hype/contracts/casino";
import { plainText } from "@hype/contracts/colour-codes";
import { compactCents } from "@hype/contracts/number-format";

import { itemArt, itemsWorth, knownName } from "./arcade-parts";
import type { DetailArt, DetailCardModel } from "./detail-card";
import { GRID_MAX } from "./detail-layout";
import { countFact } from "./social-text";
import { clampText, countOf, formatCount } from "./text";

/** A giveaway's id or its number, as in `/arcade/giveaways/<id>`. */
export const GIVEAWAY_ID_RE = /^(?:[a-f0-9]{24}|\d{1,9})$/i;

const DESCRIPTION_MAX = 160;
const TITLE_MAX = 90;

const utc = (options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
const DAY = utc({ day: "numeric", month: "long" });
const DATE = utc({ day: "numeric", month: "long", year: "numeric" });
const TIME = utc({ hour: "2-digit", hourCycle: "h23", minute: "2-digit" });

/** False for old giveaways that kept their winner but not their entries. */
const entriesKnown = (g: GiveawayDetail) =>
	g.entryCount > 0 || g.status === "active" || g.returnedToHost;

/** The state in words: when it ends, or who won and how many entered. */
function stateOf(g: GiveawayDetail, now: Date): string {
	if (g.status === "active") {
		const end = new Date(g.endsAt);
		const when = `${DAY.format(end)}, ${TIME.format(end)} UTC`;
		// Past its end until the draw job has picked the winner.
		return end > now ? `Ends ${when}.` : `Entries closed ${when}.`;
	}
	const ended = `Ended ${DATE.format(new Date(g.endedAt ?? g.endsAt))}.`;
	if (g.returnedToHost) {
		return `There was no winner, so the items went back to ${g.fromPool ? "the prize pool" : "the host"}. ${ended}`;
	}
	const winner = knownName(g.winner);
	return [
		winner ? `${winner} won.` : "",
		entriesKnown(g) ? `${formatCount(g.entryCount)} entered.` : "",
		ended,
	]
		.filter(Boolean)
		.join(" ");
}

const titleOf = (g: GiveawayDetail) =>
	clampText(plainText(g.title), TITLE_MAX) || `Giveaway #${g.number}`;

/** Every different prize once, the most valuable first (the API's order). */
function prizeArt(items: CasinoItem[]): DetailArt {
	const kinds = new Map(
		items.map((item) => [
			`${item.quality} ${item.name} ${item.image}`,
			itemArt(item),
		])
	);
	const more = kinds.size - GRID_MAX;
	return {
		...(more > 0 ? { caption: `and ${formatCount(more)} more` } : {}),
		items: [...kinds.values()],
		kind: "items",
	};
}

/** The card of a giveaway. */
export function giveawayCard(
	g: GiveawayDetail,
	now = new Date()
): DetailCardModel {
	const title = titleOf(g);
	const state = stateOf(g, now);
	const host = knownName(g.host);
	const by = host ? ` by ${host}` : "";
	const facts = [
		...(entriesKnown(g)
			? [
					{
						label: g.entryCount === 1 ? "Entry" : "Entries",
						value: formatCount(g.entryCount),
					},
				]
			: []),
		...countFact(g.items.length, "Item"),
		...(g.pot > 0 ? [{ label: "Worth", value: compactCents(g.pot) }] : []),
	];
	return {
		alt: `${title}, a giveaway${by} on titan.tf. ${state}`,
		art: prizeArt(g.items),
		facts,
		kind: "Giveaway",
		person: host ? { avatar: g.host?.avatar || null, name: host } : null,
		text: state,
		title,
	};
}

/** Title and description of a giveaway's page. */
export function giveawaySeo(
	g: GiveawayDetail,
	now = new Date()
): { description: string; title: string } {
	const host = knownName(g.host);
	const prizes = itemsWorth(g.items.length, g.pot);
	const what = prizes ? ` of ${prizes}` : "";
	const by = host ? ` by ${host}` : "";
	const lead = `Giveaway${what}${by} on titan.tf.`;
	const entries =
		g.status === "active" && g.entryCount > 0
			? ` ${countOf(g.entryCount, "entry", "entries")} so far.`
			: "";
	const name = `Giveaway #${g.number}`;
	const title = titleOf(g);
	return {
		description: clampText(
			`${lead} ${stateOf(g, now)}${entries}`,
			DESCRIPTION_MAX
		),
		title: title === name ? name : `${title} (${name})`,
	};
}
