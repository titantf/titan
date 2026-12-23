// The words of /admin/mission-submissions (titantf/titan#1490): filters,
// waves, servers, and where an accepted mission was saved. No React.
import {
	MISSION_REVIEW_HREF,
	MISSION_SUBMISSION_RESULTS,
	type MissionPoolDecision,
	type MissionSubmissionResult,
	type MissionSubmissionServer,
	type MissionWaveSummary,
} from "@hype/contracts/mission-submissions";
import {
	type MissionTarget,
	type MissionTargetRow,
	missionTargetKey,
} from "@hype/contracts/staff-mission-pools";
import type { Route } from "next";

import type { Tone } from "@/components/admin/kit/status-pill";
import { REVIEW_STATUS } from "@/components/mvm/mission-review-text";
import { countLabel } from "@/lib/format";

export const STATUS_CHIPS = MISSION_SUBMISSION_RESULTS.map((value) => ({
	label: REVIEW_STATUS[value].label,
	value,
}));

/** The status in the address bar; anything else shows the pending ones. */
export const readStatus = (value: string): MissionSubmissionResult =>
	MISSION_SUBMISSION_RESULTS.find((result) => result === value) ?? "pending";

export const submissionHref = (id: string) =>
	`${MISSION_REVIEW_HREF}/${id}` as Route;

export const EMPTY_TEXT: Readonly<
	Record<MissionSubmissionResult, { hint: string; title: string }>
> = {
	accepted: {
		hint: "Missions show up here once an admin accepts them.",
		title: "No accepted missions yet",
	},
	changes: {
		hint: "Missions wait here until their maker sends a new version.",
		title: "No mission waits for its maker",
	},
	closed: {
		hint: "Missions show up here when their maker takes them back.",
		title: "No mission was taken back",
	},
	closed_mod: {
		hint: "Missions staff turned down show up here.",
		title: "No missions closed by staff",
	},
	pending: {
		hint: "Players send missions in from the Mission Maker.",
		title: "No missions to review",
	},
};

/** What stands in for the decision buttons once a mission is decided. */
export const DECIDED_TEXT: Readonly<
	Record<Exclude<MissionSubmissionResult, "pending">, string>
> = {
	accepted: "Accepted and saved to the mission pool.",
	changes: "Waits for its maker to send a new version.",
	closed: "Its maker took it back. There is nothing to decide.",
	closed_mod: "Closed by staff. Its maker can still send a new version.",
};

/** "12 robots, 1 tank, 600 credits" */
export function waveText({ credits, robots, tanks }: MissionWaveSummary) {
	return [
		countLabel(robots, "robot"),
		tanks > 0 ? countLabel(tanks, "tank") : null,
		countLabel(credits, "credit"),
	]
		.filter((part) => part !== null)
		.join(", ");
}

export const waveTotals = (
	waves: readonly MissionWaveSummary[]
): MissionWaveSummary => ({
	credits: waves.reduce((sum, wave) => sum + wave.credits, 0),
	robots: waves.reduce((sum, wave) => sum + wave.robots, 0),
	tanks: waves.reduce((sum, wave) => sum + wave.tanks, 0),
});

/** Whether a server has the map; without a map pool nobody can tell. */
export function mapState(hasMap: boolean | null): {
	label: string;
	tone: Tone;
} {
	if (hasMap === null) {
		return { label: "No map pool", tone: "neutral" };
	}
	return hasMap
		? { label: "Has the map", tone: "good" }
		: { label: "Not in its map pool", tone: "wait" };
}

const mapRank = ({ hasMap }: MissionSubmissionServer): number => {
	if (hasMap === null) {
		return 1;
	}
	return hasMap ? 0 : 2;
};

/** Servers with the map first, those without it last; else as they came. */
export const serversByMap = (
	servers: readonly MissionSubmissionServer[]
): MissionSubmissionServer[] =>
	[...servers].sort((a, b) => mapRank(a) - mapRank(b));

/** What saving to this place does to its mission pool. */
export const poolNote = ({ poolName }: MissionTargetRow): string =>
	poolName ? `Goes into the pool ${poolName}` : "Gets a new mission pool";

/** Every server the picked places reach, each one once. */
export const serversReached = (
	rows: readonly MissionTargetRow[],
	picked: ReadonlySet<string>
): ReadonlySet<string> =>
	new Set(
		rows
			.filter((row) => picked.has(missionTargetKey(row.target)))
			.flatMap((row) => row.serverIds)
	);

/** What would go wrong with the mission on these servers, in words. */
export const warningsOn = (
	servers: readonly MissionSubmissionServer[],
	ids: ReadonlySet<string>
): string[] => [
	...new Set(
		servers
			.filter((server) => ids.has(server.id))
			.flatMap((server) => server.warnings.map(({ text }) => text))
	),
];

/** Targets under the headings of the picker, in the order the API sends. */
export function targetGroups(rows: readonly MissionTargetRow[]) {
	const groups = [
		{ label: "Everywhere", scope: "global" },
		{ label: "Server templates", scope: "template" },
		{ label: "Servers", scope: "server" },
	] as const;
	return groups
		.map(({ label, scope }) => ({
			label,
			rows: rows.filter((row) => row.target.scope === scope),
		}))
		.filter((group) => group.rows.length > 0);
}

/** What the API answers after a mission is accepted or tested. */
export type PoolResult = Pick<MissionPoolDecision, "added" | "alreadyThere">;

const NO_NAME: Readonly<Record<MissionTarget["scope"], string>> = {
	global: "All servers",
	server: "One server",
	template: "One server template",
};

/** Where the mission was saved, one line per kind of answer. */
export function resultLines(
	{ added, alreadyThere }: PoolResult,
	rows: readonly MissionTargetRow[]
): string[] {
	const names = new Map(
		rows.map((row) => [missionTargetKey(row.target), row.name])
	);
	const list = (targets: readonly MissionTarget[]) =>
		targets
			.map((t) => names.get(missionTargetKey(t)) ?? NO_NAME[t.scope])
			.join(", ");
	const lines: string[] = [];
	if (added.length > 0) {
		lines.push(`Added to the mission pool of: ${list(added)}`);
	}
	if (alreadyThere.length > 0) {
		lines.push(`Already in the mission pool of: ${list(alreadyThere)}`);
	}
	const keys = [...added, ...alreadyThere].map(missionTargetKey);
	const servers = serversReached(rows, new Set(keys)).size;
	if (servers > 0) {
		lines.push(
			servers === 1
				? "1 server plays it from its next map change"
				: `${countLabel(servers, "server")} play it from their next map change`
		);
	}
	return lines;
}
