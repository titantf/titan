// `items.tradeLink` (legacy titan/item/trade.sp): after the partner accepted
// an in-game trade request, the requester gets the partner's website trade URL
// and Steam trade-offer URL. The website secret is generated/read by the market
// package (`market/trade-partner` `getOrCreateSecret`, CSPRNG) — legacy wrote it to the wrong row.
// Capability `sso` (official servers only); presence of both players is
// enforced by the foundation through `referencedPlayers`.
import { type mongoose, ProfileModel } from "@hype/db";
import { itemsTradeLink } from "@hype/game-contract";

import { offerChoice, offerRelation } from "../../market/offer-rules";
import { getOrCreateSecret } from "../../market/trade-partner";
import { webOrigin } from "../core/motd";
import { registerEvent } from "../core/registry";
import { ownerOf } from "./common";

/** Only real Steam trade-offer links are handed out (the field is user-editable on the website). */
const STEAM_TRADE_URL_RE =
	/^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d{1,12}&token=[A-Za-z0-9_-]{1,32}$/;

export const safeSteamTradeUrl = (url: unknown): string =>
	typeof url === "string" && STEAM_TRADE_URL_RE.test(url.trim())
		? url.trim()
		: "";

/**
 * Whether the asker may get the partner's Steam link: the partner's choice for
 * Steam offers (Settings > Privacy > Trading) and blocks count in game too.
 * Unlisted passes, because the partner just agreed to share the link.
 */
async function givesSteamLink(
	value: unknown,
	askerId: mongoose.Types.ObjectId,
	partnerId: mongoose.Types.ObjectId
): Promise<boolean> {
	const choice = offerChoice(value);
	if (choice === "private") {
		return false;
	}
	const relation = await offerRelation(askerId, partnerId);
	return choice === "friends" ? relation === "friend" : relation !== "blocked";
}

export function registerTradeEvents(): void {
	registerEvent(itemsTradeLink, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		if (p.partnerSteamId === owner.steamId) {
			return ctx.reject("SELF", "You cannot trade with yourself.");
		}
		const partner = await ProfileModel.findOne(
			{ steamId: p.partnerSteamId },
			{
				"settings.tradeOffersSteam": 1,
				steamId: 1,
				tradeUrl: 1,
				userId: 1,
			},
			{ session }
		).lean();
		if (!partner?.userId) {
			return ctx.reject("PARTNER_NOT_FOUND", "Trade partner not found.");
		}
		const steamAllowed = await givesSteamLink(
			partner.settings?.tradeOffersSteam,
			owner.userId,
			partner.userId
		);
		const secret = await getOrCreateSecret(partner.userId);
		const query = new URLSearchParams({
			partner: String(partner.userId),
			secret,
		});
		return {
			partnerSteamId: p.partnerSteamId,
			steamUrl: steamAllowed ? safeSteamTradeUrl(partner.tradeUrl) : "",
			titanUrl: `${webOrigin()}/trading/new?${query.toString()}`,
		};
	});
}
