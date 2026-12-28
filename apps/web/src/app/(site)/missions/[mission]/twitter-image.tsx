/** X (Twitter) card, the same picture as opengraph-image.tsx, of a mission's records: its map's picture, name, fastest time, runs and waves. An unknown mission shares the site's default card. */
import { drawDetail } from "@/lib/og/detail-card";
import { loadMission } from "@/lib/og/load-mission";
import { cardImage, cardMetadata } from "@/lib/og/render";
import { CARD_CACHE } from "@/lib/og/theme";

// Drawn per request so its own Cache-Control (CARD_CACHE) reaches the
// browser and Cloudflare; the API reads behind it are reused for an hour.
export const dynamic = "force-dynamic";

export function generateImageMetadata({
	params,
}: {
	params?: { mission?: string };
}) {
	return cardMetadata(loadMission(params?.mission));
}

export default async function Image({
	params,
}: {
	params: Promise<{ mission: string }>;
}) {
	const { mission } = await params;
	return cardImage(loadMission(mission), drawDetail, CARD_CACHE.mission);
}
