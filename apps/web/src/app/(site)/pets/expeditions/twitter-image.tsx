/** X (Twitter) card, the same picture as opengraph-image.tsx, of pet expeditions: the maps of the day (lib/og/expeditions-card.tsx). */
import {
	drawExpeditions,
	EXPEDITIONS_CARD_SECONDS,
	loadExpeditions,
} from "@/lib/og/expeditions-card";
import { cardImage, cardMetadata } from "@/lib/og/render";

// Drawn per request so its own Cache-Control reaches the browser and
// Cloudflare; the API read behind it is reused for half an hour.
export const dynamic = "force-dynamic";

export function generateImageMetadata() {
	return cardMetadata(loadExpeditions());
}

export default function Image() {
	return cardImage(
		loadExpeditions(),
		drawExpeditions,
		EXPEDITIONS_CARD_SECONDS
	);
}
