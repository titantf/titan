"use client";

import {
	LevelBadge3D,
	RebirthBadge3D,
	SeasonRankBadge3D,
} from "@/components/badges-3d/badge-3d-kinds";
import { FamilyMedal3D } from "@/components/badges-3d/family-medal-3d";
import {
	LegacyMedal3D,
	SeasonEndBadge3D,
} from "@/components/badges-3d/medal-3d";

import type { MedalArt } from "./medal-catalog";

/** January of the first season: a stand-in date for medals not earned yet. */
const DEFAULT_START = "2026-01-01T00:00:00.000Z";

/** The season badges have three sizes of their own. */
function seasonSize(size: number, large: number): "lg" | "md" | "sm" {
	if (size >= large) {
		return "lg";
	}
	return size <= 40 ? "sm" : "md";
}

/**
 * A medal in 3D (#450), its 2D drawing first and in place of the model where
 * 3D can't be drawn. `calm` for the grid (it moves only under the pointer),
 * `interactive` for the full-screen view (drag to turn it).
 */
export function MedalArt3D({
	art,
	calm,
	className,
	interactive,
	size,
}: {
	art: MedalArt;
	calm?: boolean;
	className?: string;
	interactive?: boolean;
	size: number;
}) {
	const motion = { calm, className, interactive };
	switch (art.kind) {
		case "level":
			return (
				<LevelBadge3D
					{...motion}
					kind={art.level}
					level={art.value}
					size={size}
				/>
			);
		case "collector":
			return (
				<LevelBadge3D
					{...motion}
					complete={art.complete}
					kind={art.of}
					level={art.value}
					size={size}
				/>
			);
		case "rebirth":
			return <RebirthBadge3D {...motion} rebirths={art.rebirths} size={size} />;
		case "season-end":
			return (
				<SeasonEndBadge3D
					{...motion}
					kind={art.badge}
					season={{
						...art.season,
						startsAt: art.season.startsAt || DEFAULT_START,
					}}
					size={seasonSize(size, 96)}
				/>
			);
		case "season-rank":
			return (
				<SeasonRankBadge3D
					{...motion}
					rank={art.place}
					season={{
						...art.season,
						startsAt: art.season.startsAt || DEFAULT_START,
					}}
					size={seasonSize(size, 160)}
				/>
			);
		case "legacy":
			return (
				<LegacyMedal3D
					{...motion}
					at={art.year ? `${art.year}-06-01T00:00:00.000Z` : null}
					generation={art.generation}
					size={size}
				/>
			);
		case "family":
			return (
				<FamilyMedal3D
					{...motion}
					medalKey={art.key}
					number={art.number}
					size={size}
				/>
			);
		default:
			return null;
	}
}
