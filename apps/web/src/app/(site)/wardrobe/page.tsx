import type { WardrobeResponse } from "@hype/contracts/wardrobe";
import type { Metadata } from "next";

import { WardrobeView } from "@/components/wardrobe/wardrobe-view";
import { ENV } from "@/env";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"Stances, taunts, animated avatars and unusual effects, priced in hours of play.",
	title: "Cosmetics",
};

/**
 * The catalogue, what the viewer owns and their goal. While the `wardrobe`
 * feature flag is off the API answers 404, so this is the app's normal
 * not-found page.
 */
export default async function WardrobePage() {
	const initial = await apiGetForPage<WardrobeResponse>("/api/wardrobe");
	// The live 3D figures need the converted models. They exist only where
	// TF2_ASSETS_DIR points at them (development); everywhere else the
	// Wardrobe keeps its pictures and three.js is never loaded.
	return (
		<WardrobeView initial={initial} live3d={Boolean(ENV.TF2_ASSETS_DIR)} />
	);
}
