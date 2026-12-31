/** X (Twitter) card, the same picture as opengraph-image.tsx, of a player's collection book: the rarest items in it and how full it is. Missing or not public: the default card, public/og/titan.png. */
import { drawDetail } from "@/lib/og/detail-card";
import { collectionAlt } from "@/lib/og/inventory-alt";
import { loadCollection } from "@/lib/og/inventory-model";
import { cardImage, cardMetadata } from "@/lib/og/render";
import { CARD_CACHE } from "@/lib/og/theme";

// Drawn per request so its own Cache-Control (CARD_CACHE) reaches the
// browser and Cloudflare; the API reads behind it are reused.
export const dynamic = "force-dynamic";

export function generateImageMetadata({
	params,
}: {
	params?: { steamId?: string };
}) {
	return cardMetadata(collectionAlt(params?.steamId, "book"));
}

export default async function Image({
	params,
}: {
	params: Promise<{ steamId: string }>;
}) {
	const { steamId } = await params;
	return cardImage(loadCollection(steamId), drawDetail, CARD_CACHE.inventory);
}
