/** X (Twitter) card, the same picture as opengraph-image.tsx, of a player's wishlist: the item they want most, large, and the next three. Missing or not public: the default card, public/og/titan.png. */
import { drawDetail } from "@/lib/og/detail-card";
import { cardImage, cardMetadata } from "@/lib/og/render";
import { CARD_CACHE } from "@/lib/og/theme";
import { loadWishlist } from "@/lib/og/wishlist-model";

// Drawn per request so its own Cache-Control (CARD_CACHE) reaches the
// browser and Cloudflare; the API reads behind it are reused.
export const dynamic = "force-dynamic";

export function generateImageMetadata({
	params,
}: {
	params?: { steamId?: string };
}) {
	return cardMetadata(loadWishlist(params?.steamId));
}

export default async function Image({
	params,
}: {
	params: Promise<{ steamId: string }>;
}) {
	const { steamId } = await params;
	return cardImage(loadWishlist(steamId), drawDetail, CARD_CACHE.wishlist);
}
