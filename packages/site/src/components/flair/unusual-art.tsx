// The Unusual effect of the Wardrobe on an avatar (#1897). No hooks, so it
// renders on the server as well.
import { type DrawnEffect, drawnEffect } from "@hype/contracts/drawn-effects";
import { unusualEffectId } from "@hype/contracts/wardrobe-tf2";
import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

import { platform } from "@/lib/platform";
import { ART } from "./art";
import type { FlairContext } from "./flair-model";

const UnusualMotion = dynamic(
	() => optionalPart(import("./unusual-motion").then((m) => m.UnusualMotion)),
	{ loading: () => null }
);

const UnusualFilm = dynamic(
	() => optionalPart(import("./unusual-film").then((m) => m.UnusualFilm)),
	{ loading: () => null }
);

/** The still of TF2's effect with this number, or of one we drew ourselves:
 * apps/web/scripts/unusual-art makes both. */
export const unusualStill = (effect: DrawnEffect | number): string =>
	`/art/unusual/${effect}.webp`;

/**
 * One still picture of the effect over the top of the avatar, and on it the
 * effect in motion: itself on a profile, in a list a small film that everyone
 * who wears it shares (#1996).
 */
export function UnusualArt({
	context,
	id,
}: {
	context: FlairContext;
	id: string;
}) {
	const effect = unusualEffectId(id) ?? drawnEffect(id);
	if (effect === undefined) {
		return null;
	}
	return (
		<span {...ART} className="flair-unusual">
			{/* biome-ignore lint/performance/noImgElement: a small static still, also in the launcher */}
			<img
				alt=""
				decoding="async"
				height={128}
				loading="lazy"
				src={platform().art(unusualStill(effect))}
				width={224}
			/>
			{context === "profile" ? (
				<UnusualMotion effect={effect} />
			) : (
				<UnusualFilm effect={effect} />
			)}
		</span>
	);
}
