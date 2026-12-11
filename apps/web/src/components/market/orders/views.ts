// The four lists of /market/orders. Plain module: the server page reads it
// to check `?view=`, the client view draws the links.
export const ORDER_VIEWS = [
	{ label: "Open orders", value: "open" },
	{ label: "Closed orders", value: "closed" },
	{ label: "Bought", value: "bought" },
	{ label: "Sold", value: "sold" },
] as const;

export type OrdersView = (typeof ORDER_VIEWS)[number]["value"];
