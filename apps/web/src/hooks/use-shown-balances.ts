import { useMe } from "@/hooks/use-me";
import { shownBalance, useHeldCoins } from "@/lib/held-coins";
import type { Balances } from "@/lib/types";

/**
 * The player's own balances for the frame of the site. A win of Plinko or Slide
 * comes in when the ball has landed, not before (#6313).
 */
export function useShownBalances(balances: Balances): Balances {
	const held = useHeldCoins();
	const { dataUpdatedAt } = useMe();
	if (held.length === 0) {
		return balances;
	}
	const luckycoins = shownBalance({
		balance: balances.luckycoins,
		held,
		readAt: dataUpdatedAt,
		waiting: 0,
	});
	return { ...balances, luckycoins };
}
