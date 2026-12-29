// The words of the wishlist notifications (#4987, ./notices.ts). They hold
// only what the shop says, so the phone app shows them as they are
// (services/push/content.ts).
import { formatCredits } from "@hype/db/lib/wallet";

/** back: the shop sells it again. sale: it costs less. */
export type WishNoticeKind = "back" | "sale";

/** What the shop says about an item. */
export interface ShopNews {
	id: string;
	/** False for one that costs gems: its price is not repeated. */
	inCredits: boolean;
	name: string;
	price: number;
	/** The part of the price that is off, 0.2 for 20%. */
	sale: number;
	salePrice: number;
}

const dollars = (cents: number) => `$${formatCredits(cents)}`;
const percent = (sale: number) => `${Math.round(sale * 100)}%`;

function aboutOne(kind: WishNoticeKind, item: ShopNews): string {
	if (kind === "sale") {
		return `${item.name} is ${percent(item.sale)} off: ${dollars(item.salePrice)} instead of ${dollars(item.price)}.`;
	}
	if (!item.inCredits) {
		return `The shop sells ${item.name} now.`;
	}
	const off = item.sale > 0 ? `, ${percent(item.sale)} off` : "";
	return `The shop sells ${item.name} now for ${dollars(item.salePrice)}${off}.`;
}

/** "Hat and Coat.", or "Hat, Coat and 3 more." */
function names(items: readonly ShopNews[]): string {
	const [first, second] = items.map((item) => item.name);
	return items.length > 2
		? `${first}, ${second} and ${items.length - 2} more.`
		: `${first} and ${second}.`;
}

const TITLES: Record<WishNoticeKind, { many: string; one: string }> = {
	back: {
		many: "wishlist items in the shop",
		one: "Wishlist item in the shop",
	},
	sale: { many: "wishlist items on sale", one: "Wishlist item on sale" },
};

export function wishNoticeText(
	kind: WishNoticeKind,
	items: readonly [ShopNews, ...ShopNews[]]
): { message: string; title: string } {
	return items.length === 1
		? { message: aboutOne(kind, items[0]), title: TITLES[kind].one }
		: {
				message: names(items),
				title: `${items.length} ${TITLES[kind].many}`,
			};
}
