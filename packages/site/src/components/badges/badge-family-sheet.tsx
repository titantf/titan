"use client";

import { rebirthBoost, rebirthRule } from "@hype/contracts/rebirth";

import {
	LevelBadge3D,
	RebirthBadge3D,
} from "@/components/badges-3d/badge-3d-kinds";
import {
	careerRank,
	careerRankName,
} from "@/components/progression/level-badge-model";
import { formatNumberFull } from "@/lib/format";

import {
	type BadgeSheet,
	type BadgeSheetStep,
	percentBetween,
} from "./badge-sheet";
import { familyValue, type Holder } from "./badge-window-holders";
import {
	type BadgeFamily,
	type BadgePlace,
	type BadgeStep,
	badgeEarned,
	badgePlace,
	badgeSteps,
	nextWords,
	rebirthTerms,
	stepRange,
} from "./badge-window-model";

// The career, season and rebirth badges (#773) as the badge window shows
// them: badge-window-model.ts's steps, and where the holder stands.

const FAMILY_NOTES: Record<BadgeFamily, string> = {
	career:
		"A new grade every 25 levels, six grades a tier, eight tiers. From level 1,201 a prestige step every 100 levels.",
	rebirth:
		"Start your career level over for a lasting career XP boost and a legendary chest. These badges are kept for good.",
	season:
		"This season's card. Its rim changes at levels 5, 15, 30 and 50; past 50, every 50 levels adds a star.",
};

const fmt = formatNumberFull;

const levelsToGo = (left: number) =>
	`${fmt(left)} ${left === 1 ? "level" : "levels"} to go`;

/** One badge in 3D (#450) over its 2D drawing. */
function StepBadge({
	family,
	interactive,
	size,
	step,
}: {
	family: BadgeFamily;
	interactive: boolean;
	size: number;
	step: BadgeStep;
}) {
	if (family === "rebirth") {
		return (
			<RebirthBadge3D
				calm={!interactive}
				interactive={interactive}
				rebirths={step.sample}
				size={size}
			/>
		);
	}
	return (
		<LevelBadge3D
			calm={!interactive}
			interactive={interactive}
			kind={family}
			level={step.sample}
			showNumber={false}
			size={size}
		/>
	);
}

function howWords(family: BadgeFamily, step: BadgeStep): string {
	if (family === "career") {
		return `Reach career level ${fmt(step.from)}.`;
	}
	if (family === "season") {
		return `Reach season level ${fmt(step.from)} in a season.`;
	}
	const terms = rebirthTerms(step.from);
	return `Rebirth ${fmt(step.from)}, at career level ${fmt(terms.level)}. It makes career XP ${terms.boost}x and gives a legendary chest.`;
}

function tileLines(family: BadgeFamily, step: BadgeStep): string[] {
	if (family !== "rebirth") {
		return [stepRange(family, step, fmt)];
	}
	const terms = rebirthTerms(step.from);
	return [
		`Rebirth ${fmt(step.from)} at level ${fmt(terms.level)}`,
		`${terms.boost}x career XP, a legendary chest`,
	];
}

/** Where the holder stands, what comes next and how far it is. */
interface Standing {
	next: string;
	percent: number | null;
	standing: string;
	toGo: string | null;
}

/** A holder with no badge in the family yet (no rebirth, no season XP). */
function noStanding(family: BadgeFamily, holder: Holder): Standing {
	if (family !== "rebirth") {
		return {
			next: "Earn season XP in any game on titan.tf servers.",
			percent: null,
			standing: "no season level to show yet",
			toGo: null,
		};
	}
	const first = rebirthRule(1).level;
	const left = first - holder.career;
	return {
		next: `The first rebirth needs career level ${fmt(first)}${left > 0 ? `: ${levelsToGo(left)}` : ""}.`,
		percent: percentBetween(holder.career, 0, first),
		standing: "no rebirth yet",
		toGo: null,
	};
}

function rebirthStanding(holder: Holder, place: BadgePlace): Standing {
	const value = holder.rebirths;
	const rule = rebirthRule(value + 1);
	const left = rule.level - holder.career;
	const when = left > 0 ? `: ${levelsToGo(left)}.` : ", ready now.";
	return {
		next: `${nextWords("rebirth", place, fmt)} Rebirth ${fmt(value + 1)} at career level ${fmt(rule.level)}${when}`,
		percent: percentBetween(holder.career, 0, rule.level),
		standing: `${fmt(value)} ${value === 1 ? "rebirth" : "rebirths"}, ${rebirthBoost(value)}x career XP`,
		toGo: `${fmt(place.toNext)} more ${place.toNext === 1 ? "rebirth" : "rebirths"}`,
	};
}

function levelStanding(
	family: "career" | "season",
	holder: Holder,
	value: number,
	place: BadgePlace
): Standing {
	const steps = badgeSteps(family);
	const current = steps[place.current];
	const after = steps[place.next];
	const where =
		family === "season" && holder.place && holder.seasonNumber
			? `, #${fmt(holder.place)} in Season ${fmt(holder.seasonNumber)}`
			: "";
	const standing =
		family === "career"
			? `${careerRankName(careerRank(value))}, level ${fmt(value)}`
			: `${current?.name ?? "Season"}, season level ${fmt(value)}${where}`;
	return {
		next: nextWords(family, place, fmt),
		percent: after
			? percentBetween(value, current?.from ?? 0, after.from)
			: null,
		standing,
		toGo: levelsToGo(place.toNext),
	};
}

function standingOf(
	family: BadgeFamily,
	holder: Holder,
	value: number | null,
	place: BadgePlace | null
): Standing {
	if (value === null || place === null || place.current < 0) {
		return noStanding(family, holder);
	}
	return family === "rebirth"
		? rebirthStanding(holder, place)
		: levelStanding(family, holder, value, place);
}

/** Every badge of a family, and the holder's place among them. */
export function familySheet(
	family: BadgeFamily,
	holder: Holder | null,
	viewer: Holder | null
): BadgeSheet {
	const value = holder ? familyValue(family, holder) : null;
	const place = value === null ? null : badgePlace(family, value);
	const mine = viewer && !holder?.self ? familyValue(family, viewer) : null;
	const steps = badgeSteps(family).map(
		(step, index): BadgeSheetStep => ({
			art: (size, interactive) => (
				<StepBadge
					family={family}
					interactive={interactive}
					size={size}
					step={step}
				/>
			),
			earned: place !== null && badgeEarned(place, index),
			group: step.group,
			how: howWords(family, step),
			key: step.key,
			lines: tileLines(family, step),
			name: step.name,
			range: stepRange(family, step, fmt),
		})
	);
	const standing = holder ? standingOf(family, holder, value, place) : null;
	return {
		current: place?.current ?? -1,
		next: standing?.next ?? null,
		note: FAMILY_NOTES[family],
		percent: standing?.percent ?? null,
		standing: standing?.standing ?? null,
		steps,
		title: "Badges",
		toGo: standing?.toGo ?? null,
		viewerAt: mine === null ? -1 : badgePlace(family, mine).current,
		who: holder?.name ?? null,
	};
}
