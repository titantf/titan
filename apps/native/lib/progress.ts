// What the Progress screen shows of the battle pass and the contracts at a
// given moment. The answers stay on the phone while it is offline or the app
// is in the background, so a time that has passed is checked here again.
// Platform-free (bun-tested).
import type {
	BattlepassProgressView,
	CampaignSummary,
	MyContract,
	QuestSummary,
} from "@hype/contracts/progression";
import { type Level, shareOf, tierSegments } from "@hype/contracts/steps";

import { formatCountdown } from "./format";

/**
 * The battle pass that earns XP at `now`: started, not over, and the newest
 * start when there are two. The game servers pick it the same way
 * (`activeCampaign`).
 */
export function currentPass(
	passes: readonly CampaignSummary[],
	now: number
): CampaignSummary | undefined {
	let current: CampaignSummary | undefined;
	for (const pass of passes) {
		const starts = Date.parse(pass.startsAt);
		const open = !pass.ended && starts <= now && Date.parse(pass.endsAt) > now;
		if (open && !(current && Date.parse(current.startsAt) >= starts)) {
			current = pass;
		}
	}
	return current;
}

/** Nothing to climb, still climbing, or at the last level (no next one). */
export function passStage(
	progress: Pick<BattlepassProgressView, "level">,
	maxLevel: number
): "empty" | "climbing" | "done" {
	if (maxLevel <= 0) {
		return "empty";
	}
	return progress.level >= maxLevel ? "done" : "climbing";
}

/**
 * The levels of a pass on the timeline: the one reached is the current one,
 * and the line from it is as full as its XP. Before the first level, `lead` is
 * how far that one is.
 */
export function passStops(
	{
		level,
		xp,
		xpPerLevel,
	}: Pick<BattlepassProgressView, "level" | "xp" | "xpPerLevel">,
	maxLevel: number
): { lead: number; stops: (Level & { id: string; mark: number })[] } {
	const way = shareOf(xp, xpPerLevel);
	return {
		lead: level > 0 ? 1 : way,
		stops: tierSegments(level, maxLevel, way).map(
			({ done, id, reached = false, share }, i) => {
				const open = share === null ? "next" : "current";
				return {
					id,
					mark: i + 1,
					reached,
					share: done ? 1 : (share ?? 0),
					state: done ? "done" : open,
				};
			}
		),
	};
}

const SCOPE_NOTE: Record<NonNullable<QuestSummary["scope"]>, string> = {
	party: "Your party fills it together",
	server: "The whole server fills it together",
	team: "Your team fills it together",
};

/** Who fills a quest together, and that it is for Titan+; null: neither. */
export function questNote({
	plusOnly,
	scope,
}: Pick<QuestSummary, "plusOnly" | "scope">): string | null {
	const notes = [
		scope ? SCOPE_NOTE[scope] : null,
		plusOnly ? "Titan+ only" : null,
	].filter(Boolean);
	return notes.length > 0 ? notes.join(" · ") : null;
}

export interface OpenContract {
	/** The time left, how late it is, or that it can be claimed; null: unknown. */
	line: string | null;
	/** Finished: its reward waits for a claim. */
	ready: boolean;
	run: MyContract;
}

function openContract(run: MyContract, now: number): OpenContract | null {
	if (run.status === undefined) {
		// An answer from before the status was sent.
		return run.completed ? null : { line: null, ready: false, run };
	}
	if (run.status === "complete") {
		// Never late and never charged, however long it waits.
		return { line: "Ready to claim", ready: true, run };
	}
	if (!run.deadline) {
		return { line: null, ready: false, run };
	}
	if (Date.parse(run.deadline) > now) {
		const left = formatCountdown(run.deadline, now);
		return { line: `${left} left`, ready: false, run };
	}
	if (run.graceEndsAt && Date.parse(run.graceEndsAt) > now) {
		const left = formatCountdown(run.graceEndsAt, now);
		return { line: `Late, fee in ${left}`, ready: false, run };
	}
	return null;
}

/** The contracts the player still holds at `now`; the ones that ran out are left out. */
export const openContracts = (
	runs: readonly MyContract[],
	now: number
): OpenContract[] =>
	runs.flatMap((run) => {
		const open = openContract(run, now);
		return open ? [open] : [];
	});
