/**
 * X (Twitter) card, the same picture as opengraph-image.tsx, of one weapon.
 * Missing: the default card, public/og/titan.png.
 */
import { drawDetail } from "@/lib/og/detail-card";
import { cardImage, cardMetadata } from "@/lib/og/render";
import { CARD_CACHE } from "@/lib/og/theme";
import { loadWeaponCard } from "@/lib/og/weapon-model";

// Drawn per request so its own Cache-Control (CARD_CACHE) reaches the
// browser and Cloudflare; the API reads behind it are reused.
export const dynamic = "force-dynamic";

export function generateImageMetadata({
	params,
}: {
	params?: { name?: string };
}) {
	return cardMetadata(loadWeaponCard(params?.name));
}

export default async function Image({
	params,
}: {
	params: Promise<{ name: string }>;
}) {
	const { name } = await params;
	return cardImage(loadWeaponCard(name), drawDetail, CARD_CACHE.catalogue);
}
