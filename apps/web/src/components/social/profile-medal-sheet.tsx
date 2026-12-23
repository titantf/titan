import type {
	BadgeSheet,
	BadgeSheetStep,
} from "@/components/badges/badge-sheet";
import { badgePlace, badgeSteps } from "@/components/badges/badge-window-model";
import type { BadgeSheetRequest } from "@/components/badges/badge-window-store";
import type {
	Medal,
	MedalGroup,
	MedalSources,
} from "@/components/inventory/medals/medal-catalog";
import { MedalArt3D } from "@/components/inventory/medals/medal-model";
import { formatNumberFull } from "@/lib/format";

import {
	inspectMedal,
	medalFamilyValue,
	windowFamily,
} from "./profile-medals-model";

// A medal of the profile in the badge window (#1430): the medal large, how it
// is earned, and every medal of its group, earned or not.

const fmt = formatNumberFull;

/** The families where each medal is a step above the one before it. */
const LADDERS: ReadonlySet<string> = new Set(["contributor", "donor", "years"]);

interface MedalHolder {
	/** The profile's career level and rebirths, until the levels are read. */
	fallback: { career: number; rebirths?: number | undefined };
	sources: MedalSources;
	/** "You", or the player's name. */
	who: string;
}

/** Where the player stands in the group, and the way on. */
type Place = Pick<
	BadgeSheet,
	"current" | "next" | "percent" | "standing" | "toGo"
>;

/** A career, prestige or season group: the player's level among them. */
function levelPlace(group: MedalGroup, holder: MedalHolder): Place | null {
	const family = windowFamily(group.family);
	const [first] = group.medals;
	const inspected =
		first && inspectMedal(first, holder.sources, holder.fallback);
	if (!(family && inspected)) {
		return null;
	}
	const steps = badgeSteps(family);
	const value = medalFamilyValue(family, holder.sources, holder.fallback);
	const place = badgePlace(family, value);
	const at = (index: number) =>
		group.medals.findIndex((m) => m.model === steps[index]?.key);
	const current = at(place.current);
	const after = at(place.next);
	return {
		current,
		next: inspected.next,
		percent: inspected.percent,
		standing: inspected.standing,
		toGo:
			after >= 0 && after === current + 1
				? `${fmt(place.toNext)} ${place.toNext === 1 ? "level" : "levels"} to go`
				: null,
	};
}

/** Any other group: how many of its medals the player has. */
function setPlace(group: MedalGroup): Place {
	const { length } = group.medals;
	const earned = group.medals.filter((m) => m.earned).length;
	const missing = LADDERS.has(group.family)
		? group.medals.find((m) => !m.earned)
		: undefined;
	return {
		current: LADDERS.has(group.family)
			? group.medals.findLastIndex((m) => m.earned)
			: -1,
		next: missing ? `Next: ${missing.name}.` : null,
		percent: length > 1 ? (earned / length) * 100 : null,
		standing: `${fmt(earned)} of ${fmt(length)} earned`,
	};
}

function medalStep(medal: Medal, holder: MedalHolder): BadgeSheetStep {
	const inspected = inspectMedal(medal, holder.sources, holder.fallback);
	return {
		art: (size, interactive) => (
			<MedalArt3D
				art={medal.art}
				calm={!interactive}
				interactive={interactive}
				size={size}
			/>
		),
		detail: medal.detail,
		earned: medal.earned,
		how: medal.how,
		key: medal.id,
		lines: inspected ? [inspected.range] : [],
		name: medal.name,
		range: inspected?.range,
	};
}

/** What a press on `medal` opens: its whole group, on that medal. */
export function medalRequest(
	group: MedalGroup,
	medal: Medal,
	holder: MedalHolder
): BadgeSheetRequest {
	return {
		hint: `show every medal in ${group.title}`,
		kind: `medal:${group.family}`,
		sheet: () => ({
			...(levelPlace(group, holder) ?? setPlace(group)),
			note: group.note,
			selected: medal.id,
			steps: group.medals.map((m) => medalStep(m, holder)),
			title: group.title,
			who: holder.who,
		}),
	};
}
