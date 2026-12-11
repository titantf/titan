// Where a trade offer is opened from: a trade URL (partner + secret) or a
// trade post. The offer builder calls these two functions instead of naming
// the endpoints, so both entries share one builder.
import { api } from "@/lib/api-client";

import type { PartnerInventory, SendOfferBody } from "./types";

/** A trade post the offer is made from: its id and the items picked on the poster's side to start with. */
export interface OfferPost {
	id: string;
	items: string[];
}

/**
 * The other side's items the builder may show. From a post: only the items
 * on that post which the poster still owns (never the whole inventory).
 */
export const loadPartnerInventory = (
	partner: string,
	secret: string,
	post?: OfferPost
) =>
	post
		? api.get<PartnerInventory>(`/api/market/posts/${post.id}/offer-context`)
		: api.get<PartnerInventory>("/api/market/trades/partner/inventory", {
				partner,
				secret,
			});

/** Send the offer: through the post (no secret involved) or with the trade URL. */
export function sendOfferRequest(
	body: SendOfferBody,
	idempotencyKey: string,
	post?: OfferPost
) {
	if (!post) {
		return api.post<{ id: string }>("/api/market/trades", body, {
			idempotencyKey,
		});
	}
	const { partner: _partner, secret: _secret, ...offer } = body;
	return api.post<{ id: string }>(
		`/api/market/posts/${post.id}/offers`,
		offer,
		{
			idempotencyKey,
		}
	);
}
