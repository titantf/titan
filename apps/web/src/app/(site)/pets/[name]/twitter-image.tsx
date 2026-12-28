/** X (Twitter) card, the same picture as opengraph-image.tsx, of one species of the Petdex: its picture, number and how many there are. Missing or not public: the default card, public/og/titan.png. */
import { drawDetail } from "@/lib/og/detail-card";
import { loadPetSpecies } from "@/lib/og/pet-species-model";
import { cardImage, cardMetadata } from "@/lib/og/render";
import { CARD_CACHE } from "@/lib/og/theme";

// Drawn per request so its own Cache-Control (CARD_CACHE) reaches the
// browser and Cloudflare; the API reads behind it are reused.
export const dynamic = "force-dynamic";

export function generateImageMetadata({
	params,
}: {
	params?: { name?: string };
}) {
	return cardMetadata(loadPetSpecies(params?.name));
}

export default async function Image({
	params,
}: {
	params: Promise<{ name: string }>;
}) {
	const { name } = await params;
	return cardImage(loadPetSpecies(name), drawDetail, CARD_CACHE.catalogue);
}
