import { SubNav } from "@/components/site/sub-nav";

// Everything a player has bought, one tab each: the four lists used to be
// separate pages that did not link to each other.
const ITEMS = [
	{ exact: true, href: "/billing", title: "Billing" },
	{ exact: true, href: "/orders", title: "Gem orders" },
	{ exact: true, href: "/supply/orders", title: "Supply orders" },
	{ exact: true, href: "/market/orders", title: "Marketplace orders" },
];

/** The tabs over billing and the three order lists. */
export function PurchasesNav() {
	return <SubNav items={ITEMS} label="Your purchases" />;
}
