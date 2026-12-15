// Steam library objects → plain snapshots for the validator/processor, and
// the credential values inside web session cookies (for log scrubbing).
import type TradeOfferManager from "steam-tradeoffer-manager";

import type { OfferItem, OfferSnapshot } from "./validator";

export type TradeOffer = Parameters<
	Parameters<TradeOfferManager["getOffer"]>[1]
>[1];

export interface EconItemLike {
	amount?: number;
	app_data?: { def_index?: number | string; quality?: number | string };
	appid: number | string;
	assetid: number | string;
	contextid: number | string;
	descriptions?: { value?: string }[];
	market_hash_name?: string;
	marketable?: boolean | number;
	/** Exchange details only: asset id after the trade. */
	new_assetid?: number | string;
	tradable?: boolean | number;
}

const NOT_CRAFTABLE = /not usable in crafting/i;

const optional = <K extends string, V>(key: K, value: V | undefined) =>
	(value === undefined ? {} : { [key]: value }) as Partial<Record<K, V>>;

/** Item identity from Steam's descriptions (only present once descriptions loaded). */
export const mapItem = (i: EconItemLike): OfferItem => {
	const described = i.market_hash_name !== undefined;
	return {
		amount: i.amount === undefined ? 1 : Number(i.amount),
		appid: Number(i.appid),
		assetid: String(i.assetid),
		contextid: String(i.contextid),
		...optional("market_hash_name", i.market_hash_name),
		...optional(
			"tradable",
			i.tradable === undefined ? undefined : Boolean(Number(i.tradable))
		),
		...(described
			? {
					craftable: !(i.descriptions ?? []).some((d) =>
						NOT_CRAFTABLE.test(d?.value ?? "")
					),
					marketable: Boolean(Number(i.marketable ?? 0)),
					...optional(
						"defIndex",
						i.app_data?.def_index === undefined
							? undefined
							: String(i.app_data.def_index)
					),
					...optional(
						"quality",
						i.app_data?.quality === undefined
							? undefined
							: String(i.app_data.quality)
					),
				}
			: {}),
	};
};

export function snapshotOffer(offer: TradeOffer): OfferSnapshot {
	const created = offer.created as Date | null | undefined;
	return {
		createdAt: created ? created.getTime() : null,
		fromRealTimeTrade: Boolean(offer.fromRealTimeTrade),
		glitched: offer.isGlitched(),
		id: String(offer.id),
		isOurOffer: Boolean(offer.isOurOffer),
		itemsToGive: (offer.itemsToGive as unknown as EconItemLike[]).map(mapItem),
		itemsToReceive: (offer.itemsToReceive as unknown as EconItemLike[]).map(
			mapItem
		),
		message: offer.message ?? "",
		partner: offer.partner.getSteamID64(),
		state: offer.state,
	};
}

/** Cookie values (and the access token inside steamLoginSecure) are credentials. */
export function sessionSecrets(cookies: string[]): string[] {
	const out: string[] = [];
	for (const cookie of cookies) {
		const value = cookie.split(";")[0]?.split("=").slice(1).join("=") ?? "";
		if (!value) {
			continue;
		}
		out.push(value);
		const decoded = decodeURIComponent(value);
		out.push(decoded);
		// steamLoginSecure = <steamid>||<JWT access token>
		const [, jwt] = decoded.split("||");
		if (jwt) {
			out.push(jwt);
		}
	}
	return out;
}
