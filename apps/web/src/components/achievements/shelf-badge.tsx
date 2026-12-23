"use client";

// A medal or a level badge the player picked for the header's badge row
// (#1430). In a chunk of its own (shelf-badge-lazy.tsx): it brings the medal
// collection and its art.
import { useMemo } from "react";

import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { staffLadder } from "@/components/badges/staff-levels-model";
import { MedalArt3D } from "@/components/inventory/medals/medal-model";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";
import { medalRequest } from "@/components/social/profile-medal-sheet";
import { earnedMedals } from "@/components/social/profile-medals-model";
import {
	type StaffLevels,
	staffShelves,
} from "@/components/social/profile-medals-staff";
import { useProfileMedals } from "@/components/social/use-profile-medals";

/** As big as the coins beside it (px). */
const ART = 36;

/** One medal; nothing when the player has not earned it. */
export function ShelfMedal({
	career,
	id,
	rebirths,
	steamId,
	who,
}: {
	career: number;
	/** The medal's id in the collection. */
	id: string;
	rebirths?: number | undefined;
	steamId: string;
	/** "You", or the player's name. */
	who: string;
}) {
	const { failed, sources } = useProfileMedals(steamId);
	const found = useMemo(
		() =>
			sources
				? earnedMedals(sources).find((earned) => earned.medal.id === id)
				: undefined,
		[id, sources]
	);
	if (!(sources || failed)) {
		return <span aria-hidden="true" className="ach-shelf-blank" />;
	}
	if (!(sources && found)) {
		return null;
	}
	const { group, medal } = found;
	return (
		<BadgeTrigger
			className="ach-shelf-item"
			request={medalRequest(group, medal, {
				fallback: { career, rebirths },
				sources,
				who,
			})}
			title={`${medal.name}, ${group.title}`}
		>
			<span aria-hidden="true">
				<MedalArt3D art={medal.art} calm size={ART} />
			</span>
			<span className="sr-only">{`${medal.name}, ${group.title}`}</span>
		</BadgeTrigger>
	);
}

/** A team or role level; nothing when the player has none. */
export function ShelfLevel({
	kind,
	levels,
	who,
}: {
	/** "team", "contributor", "donor", "hero", "youtube" or "twitch". */
	kind: string;
	levels: StaffLevels;
	who: string;
}) {
	const shelf = staffShelves(levels).find((s) => s.source.kind === kind);
	const ladder = shelf && staffLadder(shelf.source);
	const step = ladder?.steps[ladder.current];
	if (!(shelf && step)) {
		return null;
	}
	return (
		<BadgeTrigger
			className="ach-shelf-item"
			request={{ ...shelf, selected: step.key, who }}
			title={step.caption}
		>
			<StaffLevelBadge {...step.target} decorative size={ART} />
			<span className="sr-only">{step.caption}</span>
		</BadgeTrigger>
	);
}
