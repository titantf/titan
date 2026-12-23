// External integrations of the commerce package: Polar (every checkout is
// created server-side) and the Steam Web API (free-trial group check).
import { ENV } from "../../env.server";
import type { CreatePolarCheckout } from "../../services/commerce/checkout";
import { STEAM_GROUP_GID } from "../../services/commerce/constants";
import { CommerceError, wrapError } from "../../services/commerce/errors";
import type { PolarProductIds } from "../../services/commerce/polar";
import { polarClient } from "../../services/commerce/polar-client";

/**
 * Product ids from env. POLAR_PRODUCT_EXCHANGE is an optional
 * pay-what-you-want product used for TF2 key / refined orders (the server
 * sets the amount from stock prices).
 */
export const polarProductIds: PolarProductIds = {
	exchange: ENV.POLAR_PRODUCT_EXCHANGE || undefined,
	expPack: ENV.POLAR_PRODUCT_EXP_PACK || undefined,
	giftcard: ENV.POLAR_PRODUCT_GIFTCARD || undefined,
	titanPlus: ENV.POLAR_PRODUCT_TITAN_PLUS || undefined,
};

/**
 * Create a Polar checkout from server-chosen parameters (see
 * services/commerce/checkout): discount codes and trials off, our return URL.
 */
export const createPolarCheckout: CreatePolarCheckout = async ({
	allowDiscountCodes,
	allowTrial,
	amount,
	externalCustomerId,
	metadata,
	products,
}) => {
	try {
		const checkout = await polarClient().checkouts.create({
			...(amount === undefined ? {} : { amount }),
			allow_discount_codes: allowDiscountCodes,
			allow_trial: allowTrial,
			external_customer_id: externalCustomerId,
			metadata,
			products,
			success_url: ENV.POLAR_SUCCESS_URL,
		});
		return { id: checkout.id, url: checkout.url };
	} catch (error) {
		throw wrapError(
			error,
			503,
			"CHECKOUT_FAILED",
			"Could not start the checkout, please try again later"
		);
	}
};

interface GroupListResponse {
	response?: { groups?: { gid: string }[]; success?: boolean };
}

/** ISteamUser/GetUserGroupList — is the player in the titan.tf Steam group? */
export async function isSteamGroupMember(steamId64: string): Promise<boolean> {
	if (!ENV.STEAM_API_KEY) {
		throw new CommerceError(
			503,
			"NOT_CONFIGURED",
			"Steam group verification is unavailable right now"
		);
	}
	const url = new URL(
		"https://api.steampowered.com/ISteamUser/GetUserGroupList/v1/"
	);
	url.searchParams.set("key", ENV.STEAM_API_KEY);
	url.searchParams.set("steamid", steamId64);
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
		if (!res.ok) {
			// 403 = private profile → group list hidden.
			return false;
		}
		const body = (await res.json()) as GroupListResponse;
		return (body.response?.groups ?? []).some(
			(g) => String(g.gid) === STEAM_GROUP_GID
		);
	} catch (error) {
		throw wrapError(
			error,
			503,
			"STEAM_UNAVAILABLE",
			"Could not reach Steam, please try again"
		);
	}
}
