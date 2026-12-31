/**
 * The four lists of a player's Market orders (#1637), each a page of its own:
 * the one list behind the pages (app/(site)/market/orders), the buttons
 * between them and the redirects of the old `/market/orders?view=` links
 * (lib/addresses/market.ts). Plain module: the server reads it too.
 */
export const ORDER_VIEWS = {
	bought: {
		description:
			"What you bought on the Market, newest first. Bundles are not listed.",
		label: "Bought",
		path: "/market/orders/bought",
		title: "What you bought · Market",
	},
	closed: {
		description:
			"Your Market buy orders that filled, ran out or were cancelled, and the credits that came back.",
		label: "Closed orders",
		path: "/market/orders/closed",
		title: "Closed orders · Market",
	},
	open: {
		description: "Your open Market buy orders and the credits they hold.",
		label: "Open orders",
		path: "/market/orders",
		title: "Your orders · Market",
	},
	sold: {
		description:
			"What you sold on the Market, newest first. Bundles are not listed.",
		label: "Sold",
		path: "/market/orders/sold",
		title: "What you sold · Market",
	},
} as const;

export type OrdersView = keyof typeof ORDER_VIEWS;

/** The order the buttons stand in. */
export const ORDER_VIEW_LIST: readonly OrdersView[] = [
	"open",
	"closed",
	"bought",
	"sold",
];

/** What `pageMetadata` takes for one of the lists: only its player sees it. */
export const ordersSeo = (view: OrdersView) => ({
	description: ORDER_VIEWS[view].description,
	noindex: true,
	path: ORDER_VIEWS[view].path,
	title: ORDER_VIEWS[view].title,
});
