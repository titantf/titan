/**
 * What Farm defence says and where things stand on the field: pure helpers of
 * the page, without a rule of their own (those are in
 * @hype/contracts/farm-defence-rules).
 */
import { FARM_RULES, farmCrop } from "@hype/contracts/farm-catalog";
import type { DefenceFinishResult } from "@hype/contracts/farm-defence";
import type { FieldCrop, moveRefusal } from "@hype/contracts/farm-defence-game";
import {
	DEFENCE,
	DEFENCE_CROP_IDS,
	DEFENCE_CROPS,
	DEFENCE_ROBOTS,
	type DefenceCropId,
	type DefenceRobotId,
	digScrap,
} from "@hype/contracts/farm-defence-rules";
import { RAID } from "@hype/contracts/farm-raid-rules";

import { countLabel, formatCredits } from "@/lib/format";

/** What a click on a tile does: plant (or raise) a crop, or dig one up. */
export type DefenceTool = DefenceCropId | "dig";

const TOOLS: readonly string[] = [...DEFENCE_CROP_IDS, "dig"];

export const isTool = (value: string | null): value is DefenceTool =>
	value !== null && TOOLS.includes(value);

export type Refusal = NonNullable<ReturnType<typeof moveRefusal>> | "full";

const REFUSALS: Readonly<Record<Refusal, string>> = {
	banned: "That crop is not for sale today.",
	best: "That crop is at its highest level.",
	busy: "Another crop stands there. Dig it up first.",
	empty: "Nothing grows there to dig up.",
	field: "That is not on the field.",
	full: "This run has as many moves as one run can have.",
	over: "The run is over.",
	poor: "Not enough scrap.",
};

export const refusalText = (refusal: Refusal): string => REFUSALS[refusal];

/** What the tool can do on a tile: plant (or raise) there, dig there, or
 * nothing. The scrap for it is not looked at. */
export function toolFits(
	tool: DefenceTool,
	crop: Pick<FieldCrop, "kind" | "level"> | undefined
): "dig" | "plant" | null {
	if (tool === "dig") {
		return crop ? "dig" : null;
	}
	const fits = !crop || (crop.kind === tool && crop.level < DEFENCE.maxLevel);
	return fits ? "plant" : null;
}

/** A tile and what a click on it does, for a screen reader. */
export function tileText(
	lane: number,
	tile: number,
	crop: Pick<FieldCrop, "hp" | "kind" | "level" | "maxHp"> | undefined,
	tool: DefenceTool
): string {
	const place = `Lane ${lane + 1}, tile ${tile + 1}`;
	if (!crop) {
		return tool === "dig"
			? `${place}. Empty.`
			: `${place}. Empty. Plant ${DEFENCE_CROPS[tool].name}.`;
	}
	const { name, price } = DEFENCE_CROPS[crop.kind];
	const health = Math.ceil((Math.max(0, crop.hp) / crop.maxHp) * 100);
	const now = `${place}. ${name}, level ${crop.level}, ${health}% health.`;
	if (tool === "dig") {
		return `${now} Dig it up for ${digScrap(crop.kind, crop.level)} scrap.`;
	}
	return tool === crop.kind && crop.level < DEFENCE.maxLevel
		? `${now} Raise its level for ${price} scrap.`
		: now;
}

/** How a crop fights, in short facts: "13 damage. Range 8." */
export function cropFacts(id: DefenceCropId): string {
	const { damage, health, range } = DEFENCE_CROPS[id];
	const facts = [`${damage} damage`, `${health} health`];
	if (range > 0) {
		facts.push(`range ${countLabel(range, "tile")}`);
	}
	return `${facts.join(", ")}.`;
}

/** The robots of a wave, counted by kind in the order of the rules. */
export function tallyRobots(
	robots: readonly { kind: DefenceRobotId }[]
): { count: number; kind: DefenceRobotId; name: string }[] {
	const counts = new Map<DefenceRobotId, number>();
	for (const { kind } of robots) {
		counts.set(kind, (counts.get(kind) ?? 0) + 1);
	}
	return Array.from(counts, ([kind, count]) => ({
		count,
		kind,
		name: DEFENCE_ROBOTS[kind].name,
	})).sort((a, b) => a.name.localeCompare(b.name));
}

/** What the day's goals paid on this run, or null when it reached none. */
export function goalsText({
	goals,
}: Pick<DefenceFinishResult, "goals">): string | null {
	if (goals.reached === 0) {
		return null;
	}
	const paid: string[] = [];
	if (goals.creditsCents > 0) {
		paid.push(formatCredits(goals.creditsCents, { unit: true }));
	}
	for (const id of goals.seeds) {
		paid.push(`1 ${farmCrop(id).name} seed`);
	}
	const parts = [
		`${countLabel(goals.reached, "daily goal")} reached${
			paid.length > 0 ? `: ${paid.join(", ")}` : ""
		}.`,
	];
	if (goals.cappedCents > 0) {
		parts.push(
			`This week's farm limit of ${formatCredits(FARM_RULES.weeklyCapCents, { unit: true })} held back ${formatCredits(goals.cappedCents, { unit: true })}.`
		);
	}
	return parts.join(" ");
}

/** What a raid run did for its row, or null on other runs. */
export function raidText({
	raid,
	raidMissed,
	waves,
}: Pick<DefenceFinishResult, "raid" | "raidMissed" | "waves">): string | null {
	if (!raid) {
		return raidMissed
			? "It did not count for the raid: the raid was over, or you defended another row that day."
			: null;
	}
	const { added, goal, held, row, waves: total } = raid;
	const part =
		added > 0
			? `Your run added ${countLabel(added, "wave")} to row ${row}.`
			: "Your best run today already holds as many waves.";
	if (!held) {
		return `${part} It holds ${total} of ${goal} now.`;
	}
	if (added === 0) {
		return `${part} The row is safe.`;
	}
	return waves >= RAID.minWaves
		? `${part} The row is safe: collect your reward on the Guild land page.`
		: `${part} The row is safe. Hold ${RAID.minWaves} waves in one run for the reward.`;
}

export const heldText = (waves: number, destroyed: number): string =>
	`${countLabel(waves, "wave")} held, ${countLabel(destroyed, "robot")} destroyed`;

/* ---------------------------------- field --------------------------------- */

/** The barn's column, in tiles. */
const BARN = 0.6;
const WIDTH = BARN + DEFENCE.tiles;

/** Where `x` units from the barn is, in percent of the field's width. */
export const fieldAt = (x: number): number =>
	((BARN + x / DEFENCE.tile) / WIDTH) * 100;

/** Where the middle of `lane` is, in percent of the field's height. */
export const laneAt = (lane: number): number =>
	((lane + 0.5) / DEFENCE.lanes) * 100;

/** The tile an arrow key moves to from tile `at` (row by row), or null. */
export function tileByKey(at: number, key: string): number | null {
	const lane = Math.floor(at / DEFENCE.tiles);
	const tile = at % DEFENCE.tiles;
	switch (key) {
		case "ArrowLeft":
			return tile > 0 ? at - 1 : null;
		case "ArrowRight":
			return tile < DEFENCE.tiles - 1 ? at + 1 : null;
		case "ArrowUp":
			return lane > 0 ? at - DEFENCE.tiles : null;
		case "ArrowDown":
			return lane < DEFENCE.lanes - 1 ? at + DEFENCE.tiles : null;
		default:
			return null;
	}
}
