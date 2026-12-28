/** X (Twitter) card, the same picture as opengraph-image.tsx, of a player's MvM Book: the missions, stars and chests in it. Missing or not public: the default card, public/og/titan.png. */
import { drawDetail } from "@/lib/og/detail-card";
import { loadMissionBook } from "@/lib/og/mission-book-model";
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
	return cardMetadata(loadMissionBook(params?.steamId));
}

export default async function Image({
	params,
}: {
	params: Promise<{ steamId: string }>;
}) {
	const { steamId } = await params;
	return cardImage(loadMissionBook(steamId), drawDetail, CARD_CACHE.inventory);
}
