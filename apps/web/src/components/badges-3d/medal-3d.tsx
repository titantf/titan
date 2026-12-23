"use client";

import { Badge3D } from "@/components/badges-3d/badge-3d";
import {
	type Badge3DMotion,
	isXmas,
	medalSeasonColor,
} from "@/components/badges-3d/badge-3d-kinds";
import {
	legacyBadgeKey,
	seasonEndBadgeKey,
} from "@/components/badges-3d/badge-keys";
import { LegacyMedal } from "@/components/brand/legacy-medal";
import {
	SeasonBadgeArt,
	type SeasonBadgeArtKind,
} from "@/components/seasons/season-badge-art";
import type { SeasonLook } from "@/components/seasons/season-look";

/*
 * The 3D medals only the website draws (titan#450): their 2D art lives in
 * apps/web, so they sit here, next to the shared ones in badge-3d-kinds.tsx.
 */

/** A season-end medal (#1, top 10, level 50...) in 3D, in its season's colour. */
export function SeasonEndBadge3D({
	calm,
	className,
	interactive,
	kind,
	season,
	size = "md",
}: Badge3DMotion & {
	kind: SeasonBadgeArtKind;
	season: SeasonLook;
	size?: "sm" | "md" | "lg";
}) {
	return (
		<Badge3D
			badgeKey={seasonEndBadgeKey(kind, isXmas(season))}
			calm={calm}
			className={className}
			fallback={<SeasonBadgeArt kind={kind} season={season} size={size} />}
			interactive={interactive}
			seasonColor={medalSeasonColor(season)}
		/>
	);
}

/** What the clasp of a legacy medal says (the Titan 1 model has its own). */
function legacyClasp(generation: 1 | 2 | 3, year: number | null) {
	if (generation === 1) {
		return null;
	}
	// A Titan 1 player's Titan 2 medal has no year: its clasp names the
	// generation, as the 2D one does (#1331).
	return generation === 2 && year ? year : `TITAN ${generation}`;
}

/** A legacy medal in 3D, the Titan 2 one with its enlist year on the clasp. */
export function LegacyMedal3D({
	at,
	calm,
	className,
	generation,
	interactive,
	size = 48,
}: Badge3DMotion & {
	at: string | null;
	generation: 1 | 2 | 3;
	size?: number;
}) {
	const year = at ? new Date(at).getUTCFullYear() : null;
	return (
		<Badge3D
			badgeKey={legacyBadgeKey(generation)}
			calm={calm}
			clasp={legacyClasp(generation, year)}
			className={className}
			fallback={<LegacyMedal at={at} generation={generation} size={size} />}
			interactive={interactive}
		/>
	);
}
