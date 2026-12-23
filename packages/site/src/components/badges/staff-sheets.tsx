import { LevelBadge3D } from "@/components/badges-3d/badge-3d-kinds";
import { StaffBadge3D } from "@/components/badges-3d/staff-badge-3d";
import {
	StaffLevelBadge,
	type StaffLevelBadgeTarget,
} from "@/components/progression/staff-level-badge";
import { formatNumberFull } from "@/lib/format";

import type { BadgeSheet, BadgeSheetStep } from "./badge-sheet";
import type { BadgeLadderRequest } from "./badge-window-store";
import { staffLadder } from "./staff-levels-model";

// The badge window's sheets for the levels that are not a game level (#1430):
// team rank, contributor, donor, Hero, YouTube, Twitch, and the battle pass
// ticket. Loaded with the
// window, so the chips that open it stay light.

/** The battle pass: one ticket, with the level in the running pass on it. */
function passSheet(level: number, who: string): BadgeSheet {
	return {
		current: 0,
		note: "The ticket of the running battle pass, with the level reached in it.",
		percent: null,
		standing: `battle pass level ${formatNumberFull(level)}`,
		steps: [
			{
				art: (size, interactive) => (
					<LevelBadge3D
						calm={!interactive}
						interactive={interactive}
						kind="pass"
						level={level}
						size={size}
					/>
				),
				earned: true,
				how: "Earn battle pass XP while a battle pass runs.",
				key: "pass",
				lines: [],
				name: "Battle pass",
				range: `Level ${formatNumberFull(level)}`,
			},
		],
		title: "Battle pass",
		who,
	};
}

function stepArt(target: StaffLevelBadgeTarget): BadgeSheetStep["art"] {
	return (size, interactive) =>
		interactive ? (
			<StaffBadge3D size={size} target={target} />
		) : (
			<StaffLevelBadge {...target} decorative size={size} />
		);
}

/** What the window shows of a team, role or pass level. */
export function ladderSheet(request: BadgeLadderRequest): BadgeSheet {
	const { extra, selected, source, who } = request;
	if (source.kind === "pass") {
		return passSheet(source.level, who);
	}
	const ladder = staffLadder(source);
	return {
		current: ladder.current,
		extra,
		next: ladder.next,
		note: ladder.note,
		percent: ladder.percent,
		selected,
		standing: ladder.standing,
		steps: ladder.steps.map(
			(step, index): BadgeSheetStep => ({
				art: stepArt(step.target),
				detail: `${step.tier}.`,
				earned: index <= ladder.current,
				how: step.how,
				key: step.key,
				lines: [step.range],
				name: step.name,
				range: step.range,
			})
		),
		title: ladder.title,
		who,
	};
}
