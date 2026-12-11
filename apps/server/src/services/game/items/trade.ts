// `items.tradeLink` (legacy titan/item/trade.sp): after the partner accepted
// an in-game trade request, the requester gets the partner's website trade URL
// and Steam trade-offer URL. The website secret is generated/read by the market
// package (`market/trade-partner` `getOrCreateSecret`, CSPRNG) — legacy wrote it to the wrong row.
// Capability `sso` (official servers only); presence of both players is
// enforced by the foundation through `referencedPlayers`.
import { ProfileModel } from "@hype/db";
import { itemsTradeLink } from "@hype/game-contract";

import { getOrCreateSecret } from "../../market/trade-partner";
import { webOrigin } from "../core/motd";
import { registerEvent } from "../core/registry";
import { ownerOf } from "./common";

/** Only real Steam trade-offer links are handed out (the field is user-editable on the website). */
const STEAM_TRADE_URL_RE =
	/^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d{1,12}&token=[A-Za-z0-9_-]{1,32}$/u;

export const safeSteamTradeUrl = (url: unknown): string =>
	typeof url === "string" && STEAM_TRADE_URL_RE.test(url.trim())
		? url.trim()
		: "";

export function registerTradeEvents(): void {
	registerEvent(itemsTradeLink, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		if (p.partnerSteamId === owner.steamId) {
			return ctx.reject("SELF", "You cannot trade with yourself.");
		}
		const partner = await ProfileModel.findOne(
			{ steamId: p.partnerSteamId },
			{ steamId: 1, tradeUrl: 1, userId: 1 },
			{ session }
		).lean();
		if (!partner?.userId) {
			return ctx.reject("PARTNER_NOT_FOUND", "Trade partner not found.");
		}
		const secret = await getOrCreateSecret(partner.userId);
		const query = new URLSearchParams({
			partner: String(partner.userId),
			secret,
		});
		return {
			partnerSteamId: p.partnerSteamId,
			steamUrl: safeSteamTradeUrl(partner.tradeUrl),
			titanUrl: `${webOrigin()}/trading/new?${query.toString()}`,
		};
	});
}
