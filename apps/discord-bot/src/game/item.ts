// /item and /market: an item found by name, with its shop price (/item) or its
// market numbers (/market): lowest listing, buy orders and recent sales. One
// lookup for both, the same data as the item's market page.
import type { ItemLookup } from "../backend-world";
import type { PanelBlock } from "../cards/panel";
import type { Figure } from "../cards/parts";
import type { Command, CommandContext } from "../context";
import { escapeText, notice, option } from "../interaction";
import { credits, cutText, joinedLines, num } from "../text";
import { panelReply } from "./panel-reply";

type Found = Extract<ItemLookup, { status: "ok" }>;
type Market = Found["market"];

const QUERY_MAX = 64;
const ABOUT_MAX = 90;

/** A price under its name; "None" is no amount, so it has no icon. */
const price = (label: string, cents: number | null): Figure =>
	cents === null
		? { label, value: "None" }
		: { currency: "credits", label, value: credits(cents) };

/** Null without a price of a week ago: "New" when it did sell this week. */
function change({ change7dPct: pct, volume7d }: Market): string {
	if (pct === null) {
		return volume7d === 0 ? "No sales" : "New";
	}
	const sign = pct > 0 ? "+" : "";
	return `${sign}${pct.toFixed(1)}%`;
}

function hero({ item }: Found, figure: Figure) {
	// One card line: a multi-line description keeps its lines apart (#1257).
	const about = joinedLines(item.description, ABOUT_MAX);
	return {
		figure,
		lines: [`${item.quality} ${item.type}`, ...(about ? [about] : [])],
		name: item.name,
		picture: item.image,
		type: "hero",
	} satisfies PanelBlock;
}

/** Message text, not on the card: a card cuts a long line of names off. */
const alsoText = (also: string[]) =>
	also.length
		? {
				content: `Also found: ${also.map(escapeText).join(", ")}. Type the full name to pick one.`,
			}
		: {};

function itemBlocks(found: Found): PanelBlock[] {
	const { item, market } = found;
	return [
		hero(found, price("Shop", item.shopPrice)),
		{
			items: [
				price("Lowest listing", market.lowestListing),
				{ label: "Listings", value: num(market.listings) },
				{ label: "Sold in 7 days", value: num(market.volume7d) },
			],
			type: "tiles",
		},
	];
}

const sales = (m: Market): Figure[] => [
	price("Median 24 hours", m.median24h),
	price("Median 7 days", m.median7d),
	{
		label: "Sold 24 h / 7 d",
		value: `${num(m.volume24h)} / ${num(m.volume7d)}`,
	},
	{ label: "7 day change", value: change(m) },
];

function marketBlocks(found: Found): PanelBlock[] {
	const { market } = found;
	return [
		hero(found, price("Lowest", market.lowestListing)),
		{
			items: [
				{ label: "Listings", value: num(market.listings) },
				price("Top buy order", market.topOrder),
				{
					label: "Buy orders",
					value: `${num(market.orderCount)} for ${num(market.ordersWanted)}`,
				},
			],
			type: "tiles",
		},
		{ items: sales(market), type: "tiles" },
	];
}

const MODES = {
	item: { blocks: itemBlocks, title: "Item" },
	market: { blocks: marketBlocks, title: "Market" },
} as const;

/** /item or /market: the `name` option names the item. */
export const itemCommand =
	(ctx: CommandContext, mode: keyof typeof MODES): Command =>
	async (i) => {
		const raw = option(i, "name");
		const query = typeof raw === "string" ? cutText(raw.trim(), QUERY_MAX) : "";
		if (!query) {
			return notice("Tell me which item: give its name.");
		}
		const found = await ctx.backend.item(query);
		if (found.status !== "ok") {
			return notice(
				`No item found for "${escapeText(query)}". Try a shorter part of the name.`
			);
		}
		const { item } = found;
		const marketPath = `/market/${encodeURIComponent(item.id)}`;
		return panelReply(ctx, {
			blocks: MODES[mode].blocks(found),
			buttons:
				mode === "item" && item.shopPrice !== null
					? [
							["Market", marketPath],
							["Shop", "/shop"],
						]
					: [["Market", marketPath]],
			...alsoText(found.also),
			name: mode,
			right: item.quality,
			title: MODES[mode].title,
		});
	};
