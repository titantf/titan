import type { ShopBundles } from "@hype/contracts/shop-bundles";

/** Two full rows on a wide screen; "See all" has the rest. */
export const THEMES_SHOWN = 6;

/**
 * The bundles the shop's front page shows: every one staff made and the first
 * profile themes. The page sends these alone, not all with all their items.
 */
export function frontBundles({ bundles }: ShopBundles): ShopBundles {
	const themes = bundles.filter(({ theme }) => theme).slice(0, THEMES_SHOWN);
	return {
		bundles: [...bundles.filter(({ theme }) => theme === null), ...themes],
	};
}
