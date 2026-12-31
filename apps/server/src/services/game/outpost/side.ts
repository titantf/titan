// The two sides of an Outpost listing as the game menus show them: titan
// posts are priced in credits, TF2 listings in keys and metal (#1375). The
// same lines make the short text of the list and the chat ads. Pure functions.
import {
	formatScrapShort,
	type ItemPrice,
	totalPrice,
} from "@hype/contracts/tf2-trading/item-price";
import type { Listing } from "@hype/contracts/tf2-trading/listing";
import type { TradePost } from "@hype/contracts/trade-posts";
import type { OutpostLine, OutpostSide } from "@hype/game-contract";

import {
	joinNames,
	plainCredits,
	plainGems,
} from "../../market/trade-post-text";

const SPACE_RE = /\s+/g;
/** Text people wrote themselves, on one line. */
export const oneLine = (text: string): string =>
	text.replace(SPACE_RE, " ").trim();

/** A line, and how the short text calls it. */
interface Line extends OutpostLine {
	short: string;
}

/** A side in full, with the part the short text needs on top. */
interface Side {
	lines: Line[];
	/** Some lines have no known price, so the total is a minimum. */
	partial: boolean;
	total: string;
}

export interface Sides {
	has: Side;
	wants: Side;
}

const counted = (name: string, quantity: number): string =>
	quantity > 1 ? `${quantity.toLocaleString("en-US")}x ${name}` : name;

const each = (price: string, quantity: number): string =>
	price && quantity > 1 ? `${price} each` : price;

/** A line that is its own price: credits, gems, "Offers". */
const plain = (name: string): Line => ({
	name,
	price: "",
	quantity: 1,
	short: name,
});

/* --------------------------------- TF2 items ------------------------------- */

interface Tf2Line {
	name: string;
	price?: ItemPrice;
	quantity: number;
}

/**
 * The same item listed several times is one line. Copies of one name can have
 * another price (one is uncraftable): those are a line of their own.
 */
function grouped(lines: readonly Tf2Line[]): Tf2Line[] {
	const byItem = new Map<string, Tf2Line>();
	for (const line of lines) {
		const key = `${line.price?.scrap ?? ""}:${line.name}`;
		const known = byItem.get(key);
		byItem.set(
			key,
			known ? { ...known, quantity: known.quantity + line.quantity } : line
		);
	}
	return [...byItem.values()];
}

/** Keys and metal are prices themselves: only market items show one. */
const isCurrency = (price: ItemPrice | undefined): boolean =>
	price !== undefined && price.source !== "listings";

function tf2Line({ name, price, quantity }: Tf2Line): Line {
	const text =
		price && !isCurrency(price)
			? formatScrapShort(price.scrap, price.keyScrap)
			: "";
	return {
		name: oneLine(name),
		price: each(text, quantity),
		quantity,
		short:
			price?.source === "shop"
				? `${quantity.toLocaleString("en-US")} ${quantity === 1 ? "key" : "keys"}`
				: counted(oneLine(name), quantity),
	};
}

function tf2Side(items: readonly Tf2Line[], offers: readonly string[]): Side {
	const lines = grouped(items);
	const total = totalPrice(lines);
	return {
		lines: [
			...lines.map(tf2Line),
			...offers.map((text) => plain(oneLine(text) || "Offers")),
		],
		partial: total !== null && total.unpriced > 0,
		// Two keys are not worth "2 keys" again.
		total:
			total && lines.some((line) => !isCurrency(line.price))
				? formatScrapShort(total.scrap, total.keyScrap)
				: "",
	};
}

export function tf2Sides(listing: Listing): Sides {
	return {
		has: tf2Side(
			listing.haves.map(({ name, price }) => ({ name, price, quantity: 1 })),
			[]
		),
		wants: tf2Side(
			listing.wants.flatMap((want) =>
				want.kind === "item"
					? [
							{
								name: want.item.name,
								price: want.item.price,
								quantity: want.quantity,
							},
						]
					: []
			),
			listing.wants.flatMap((want) =>
				want.kind === "offers" ? [want.text] : []
			)
		),
	};
}

/* -------------------------------- titan items ------------------------------ */

interface TitanLine {
	cents?: number;
	item: { name: string; quality: string } | null;
}

function titanSide(
	items: readonly TitanLine[],
	{ credits, gems, offers }: { credits: number; gems: number; offers: boolean }
): Side {
	const byName = new Map<string, { cents: number; quantity: number }>();
	for (const { cents = 0, item } of items) {
		if (item) {
			const name = oneLine(`${item.quality} ${item.name}`);
			const quantity = (byName.get(name)?.quantity ?? 0) + 1;
			byName.set(name, { cents, quantity });
		}
	}
	const known = [...byName.values()];
	const worth = known.reduce(
		(sum, { cents, quantity }) => sum + cents * quantity,
		0
	);
	const partial = gems > 0 || known.some(({ cents }) => cents === 0);
	return {
		lines: [
			...[...byName].map(([name, { cents, quantity }]) => ({
				name,
				price: each(cents > 0 ? plainCredits(cents) : "", quantity),
				quantity,
				short: counted(name, quantity),
			})),
			...(credits > 0 ? [plain(plainCredits(credits))] : []),
			...(gems > 0 ? [plain(plainGems(gems))] : []),
			...(offers ? [plain("Offers")] : []),
		],
		partial,
		total: worth > 0 ? plainCredits(worth + credits) : "",
	};
}

export function titanSides(post: TradePost): Sides {
	const amountOf = (kind: "credits" | "gems"): number =>
		post.wants
			.filter((want) => want.kind === kind)
			.reduce((sum, want) => sum + (want.amount ?? 0), 0);
	return {
		has: titanSide(
			// An item that was sold or switched off since is not on offer any more.
			post.has.items.flatMap(({ gone, item, marketPrice, stopped }) =>
				gone || stopped ? [] : [{ cents: marketPrice?.cents, item }]
			),
			{ credits: post.has.credits, gems: post.has.gems, offers: false }
		),
		wants: titanSide(
			post.wants.flatMap(({ item, kind, marketPrice }) =>
				kind === "item" ? [{ cents: marketPrice?.cents, item }] : []
			),
			{
				credits: amountOf("credits"),
				gems: amountOf("gems"),
				offers: post.wants.some((want) => want.kind === "offers"),
			}
		),
	};
}

/* ----------------------------------- text ---------------------------------- */

/** "Team Captain, 3 keys +2 more (67 keys+)": the price is never cut off. */
export function sideText(side: Side, max: number): string {
	const total = side.total ? ` (${side.total}${side.partial ? "+" : ""})` : "";
	return (
		joinNames(
			side.lines.map((line) => line.short),
			Math.max(max - total.length, 12)
		) + total
	);
}

/** A side as the details menu reads it. */
export const sideView = (side: Side): OutpostSide => ({
	lines: side.lines.map(({ name, price, quantity }) => ({
		name,
		price,
		quantity,
	})),
	total: side.total && side.partial ? `${side.total} or more` : side.total,
});
