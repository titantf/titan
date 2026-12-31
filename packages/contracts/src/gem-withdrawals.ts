import { BOT_GEMS_HOLD_DAYS } from "./withdrawal-limits";

/**
 * Whether gems can leave the site, in words (titantf/titan#524): the docs and
 * the Terms show `closed` or the others, by the `withdraw` switch
 * (./feature-switches).
 */
export const GEM_WITHDRAWAL_TEXT = {
	closed:
		"Gems have no cash value and cannot be withdrawn or exchanged for TF2 items or money.",
	open: `Gems you bought with TF2 metal or keys, or earned by playing, can be exchanged for TF2 items from our trade bot, at 1,000 gems per Refined Metal. After you buy gems with TF2 metal or keys, you can withdraw again ${BOT_GEMS_HOLD_DAYS} days later. All other gems, such as gems from other players and anything you win in a game of chance, can never be withdrawn. Gems have no cash value and are never paid out as money.`,
	rules:
		"You need a linked Steam account, a minimum level, playing time and account age, no ban on Titan, no trade ban on Titan or Steam, and a trade reputation that is not too low. The page shows the exact numbers, what you still miss, and how much you can withdraw in 24 hours.",
	steps:
		"The gems leave your balance when you order, and the items are held for you. Staff check every order, then our trade bot sends the items to your Steam trade URL. If the offer is declined, expires or is cancelled, your gems come back. If anything else goes wrong, staff look at your order.",
} as const;

/**
 * The one line at every game of chance, at chests and on the withdraw page
 * (titantf/titan#5104), true with withdrawals closed and open. The game servers
 * have it as TITAN_WINNINGS_NOTE (include/titan/arcade.inc).
 */
export const WINNINGS_NOTE =
	"Winnings can't be withdrawn as TF2 items or money.";

/** The page that takes the orders, and its name in a link. */
export const GEM_WITHDRAWAL_PAGE = {
	href: "/bank/withdraw",
	title: "TF2 items for gems",
} as const;
