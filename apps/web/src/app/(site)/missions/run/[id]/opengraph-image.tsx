/** Share card of a finished MvM run: its map's picture, the mission, the time, the team and the waves. An unknown run shares the site's default card. */
import { drawDetail } from "@/lib/og/detail-card";
import { loadMissionRun } from "@/lib/og/load-mission-run";
import { cardImage, cardMetadata } from "@/lib/og/render";
import { CARD_CACHE } from "@/lib/og/theme";

// Drawn per request so its own Cache-Control (CARD_CACHE) reaches the
// browser and Cloudflare; the API reads behind it are reused for an hour.
export const dynamic = "force-dynamic";

export function generateImageMetadata({
	params,
}: {
	params?: { id?: string };
}) {
	return cardMetadata(loadMissionRun(params?.id));
}

export default async function Image({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return cardImage(loadMissionRun(id), drawDetail, CARD_CACHE.mission);
}
