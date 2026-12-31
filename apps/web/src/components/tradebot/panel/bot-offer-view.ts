// Pure rules for the trade offer the bot sends for an order (unit-tested in
// bot-offer-view.test.ts). Without one the player sends the items with the
// order code. An open order can switch between the two.
import type { BotBackpack, BotOffersOff } from "@hype/contracts/bot-exchange";
import type { BotItem } from "@hype/contracts/bot-exchange-limits";

import type { KeyOrder, TradebotConfig } from "../types";
import {
	closedNotice,
	itemsLabel,
	ORDER_STEPS,
	orderGives,
	steamItemsLabel,
} from "./view";

export interface OfferView {
	/** Label of the button that asks for an offer; null = nothing to ask for. */
	ask: string | null;
	/** The items are sent with the code now, so its steps are shown. */
	byCode: boolean;
	description: string;
	/** The offer to accept on Steam; null while there is none. */
	offerId: string | null;
	title: string;
}

/** Switches an open order from the code to the bot. */
export const LET_BOT_SEND = "Let the bot send an offer";

/** What the page knows of the bot's offers. */
type OfferConfig = Pick<
	TradebotConfig,
	"botOffersOff" | "botOnline" | "botSendsOffers" | "mode"
>;

/** Why the bot can't send an offer now; null = it can. */
export const whyNoOffer = (
	config: OfferConfig | undefined
): BotOffersOff | null =>
	config?.botSendsOffers ? null : (config?.botOffersOff ?? "off");

/** Said under the bot's choice when it can't be picked. */
export const NO_OFFER_TEXT: Record<BotOffersOff, string> = {
	busy: "The bot is busy with another trade. Try again in a few minutes, or send it yourself now.",
	off: "The bot doesn't send offers at the moment. You can still send it yourself.",
	offline: "The bot is offline, so it can't send offers right now.",
};

/** The offer of these is still under way and takes one of the bot's places. */
const HOLDS_PLACE = new Set(["wanted", "sending", "sent", "cancelling"]);

/** Whether it can for this order, whose own offer never makes the bot "busy". */
export function sendsFor(
	order: KeyOrder,
	config: OfferConfig | undefined
): boolean {
	if (!(config?.mode === "bot" && config.botOnline)) {
		return false;
	}
	const why = whyNoOffer(config);
	return (
		why === null ||
		(why === "busy" && HOLDS_PLACE.has(order.botOffer?.state ?? ""))
	);
}

/** Reasons after which the saved trade link may be the wrong one. */
const LINK_REASONS = new Set(["NO_TRADE_LINK", "SEND_FAILED"]);

/** Title of the bot's offer that is gone on Steam without a payment. */
const GONE: Record<string, string> = {
	STEAM_CANCELED: "The trade offer was cancelled",
	STEAM_COUNTERED: "You changed the trade offer",
	STEAM_DECLINED: "You declined the trade offer",
	STEAM_EXPIRED: "The trade offer has expired",
};

/**
 * What to do next. The server's own text for these is about an offer the
 * player sent, so it asks for a new one from them.
 */
const goneText = (reason: string, sends: boolean): string =>
	[
		reason === "STEAM_COUNTERED"
			? "The bot never takes a changed offer, so your items were not taken."
			: "Your items were not taken.",
		sends
			? "Ask for a new offer, or send the items yourself."
			: "Send the items yourself with the code.",
	].join(" ");

/**
 * What to say about the bot's offer while the order waits for the player.
 * null = no offer from the bot: the player sends the items with the code.
 */
export function offerView(
	order: KeyOrder,
	/** The bot sends offers right now. */
	sends: boolean
): OfferView | null {
	const offer = order.botOffer;
	if (order.status !== "pending" || !offer) {
		return null;
	}
	const view = { ask: null, byCode: false, offerId: null };
	const items = steamItemsLabel(order.give, order.itemCount);
	switch (offer.state) {
		case "wanted":
		case "sending":
			return {
				...view,
				description: sends
					? `The bot makes a Steam trade offer for ${items}. This takes a moment.`
					: "The bot can't send offers right now. Wait until it can, or send the items yourself.",
				title: "Sending your trade offer",
			};
		case "sent":
			return {
				...view,
				description: `Accept it on Steam and confirm it in your Steam mobile app. It asks for ${items} and nothing else. This page updates by itself.`,
				offerId: offer.tradeOfferId,
				title: "Your trade offer is waiting for you",
			};
		case "cancelling":
			return {
				...view,
				ask: sends ? LET_BOT_SEND : null,
				byCode: true,
				description:
					"The bot takes its offer back, so do not accept it. Send the items yourself with the code.",
				title: `Send ${orderGives(order)}`,
			};
		case "closed": {
			const reason = offer.reason ?? "";
			const title = GONE[reason];
			return {
				...view,
				ask: sends ? "Ask for a new offer" : null,
				byCode: !sends,
				description: title
					? goneText(reason, sends)
					: (offer.message ?? "Your items were not taken."),
				title: title ?? "The trade offer is gone",
			};
		}
		default:
			return {
				...view,
				ask: sends && offer.state === "failed" ? "Ask for a new offer" : null,
				byCode: true,
				description: offer.message ?? "Send the items yourself with the code.",
				title: "The bot could not send an offer",
			};
	}
}

/** Show the saved trade link: the last offer failed because of it. */
export const linkInDoubt = (order: KeyOrder): boolean =>
	order.status === "pending" &&
	order.botOffer?.state === "failed" &&
	LINK_REASONS.has(order.botOffer.reason ?? "");

/** The steps of an order; the first one says whose offer it waits for. */
export const orderSteps = (order: KeyOrder): readonly string[] =>
	order.botOffer && order.botOffer.state !== "cancelling"
		? ["Waiting for you", ...ORDER_STEPS.slice(1)]
		: ORDER_STEPS;

/**
 * Items that came and pay nothing: the order was already paid, or long over.
 * A late payment is settled once staff paid the order out.
 */
export function extraNotice(
	order: KeyOrder
): { message: string; title: string } | null {
	const offer = order.botOffer;
	if (offer?.state !== "extra" || !offer.message) {
		return null;
	}
	const late = offer.reason === "PAID_LATE";
	if (late && order.status === "fulfilled") {
		return null;
	}
	return {
		message: offer.message,
		title: late ? "Staff will check your payment" : "You paid twice",
	};
}

/**
 * Notice for the last order once it is closed. Items that came after its end
 * go first: "nothing was taken" would be wrong then.
 */
export function lastOrderNotice(
	order: KeyOrder
): { message: string; title: string } | null {
	const extra = extraNotice(order);
	if (extra) {
		return extra;
	}
	const closed = closedNotice(order);
	const unanswered =
		order.status === "expired" && order.botOffer?.sentAt && !order.lastDecline;
	return closed && unanswered
		? {
				...closed,
				message:
					"You did not accept the bot's trade offer in time, so nothing was taken. Start a new order to try again.",
			}
		: closed;
}

/** Said before an order: the bot could not ask for these items. null = all fine. */
export function backpackNotice(
	backpack: BotBackpack | undefined,
	give: BotItem,
	count: number
): { message: string; title: string } | null {
	if (backpack?.status === "private") {
		return {
			message:
				"The bot cannot see your items, so it cannot ask for them. Set your inventory to public in your Steam privacy settings, then come back.",
			title: "Your Steam inventory is private",
		};
	}
	if (backpack?.status !== "ok" || backpack[give] >= count) {
		return null;
	}
	return {
		message: `This trade needs ${itemsLabel(give, count)}. Your Steam backpack has ${itemsLabel(give, backpack[give])} that can be traded.`,
		title: "You do not have enough items",
	};
}
