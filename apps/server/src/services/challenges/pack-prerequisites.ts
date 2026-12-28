// The packs to finish before another one opens, for the challenges hub
// (./hub.ts): their names, and which of them this player has not finished.
import type { mongoose } from "@hype/db";

import type { PackReads, RequirementDoc } from "./pack-reads";

/** What a player has of a challenge. */
interface PlayerRow {
	challengeId: mongoose.Types.ObjectId;
	status: string;
}

interface Prerequisites {
	/** Set id → names of prerequisite sets the user has not finished. */
	lockedBy: Map<string, string[]>;
	/** Name of every prerequisite set by its id. */
	names: Map<string, string>;
}

export async function prerequisitesOf(
	requirements: RequirementDoc[],
	rows: PlayerRow[],
	reads: PackReads
): Promise<Prerequisites> {
	const requiredSetIds = [
		...new Set(requirements.map((r) => String(r.requiredSetId))),
	];
	if (requiredSetIds.length === 0) {
		return { lockedBy: new Map(), names: new Map() };
	}
	const [requiredChallenges, requiredSets] = await Promise.all([
		reads.requiredSteps(requiredSetIds),
		reads.requiredSets(requiredSetIds),
	]);
	const completedIds = new Set(
		rows
			.filter((r) => r.status === "completed")
			.map((r) => String(r.challengeId))
	);
	const unfinished = new Set(
		requiredChallenges
			.filter((c) => !completedIds.has(String(c._id)))
			.map((c) => String(c.setId))
	);
	const names = new Map(requiredSets.map((s) => [String(s._id), s.name]));
	const lockedBy = new Map<string, string[]>();
	for (const r of requirements) {
		const required = String(r.requiredSetId);
		if (unfinished.has(required)) {
			const list = lockedBy.get(String(r.setId)) ?? [];
			list.push(names.get(required) ?? "Unknown set");
			lockedBy.set(String(r.setId), list);
		}
	}
	return { lockedBy, names };
}

/** Set id → every pack to finish first, in the order staff added them. */
export function packsBefore(
	requirements: RequirementDoc[],
	names: Map<string, string>
): Map<string, string[]> {
	const out = new Map<string, string[]>();
	const added = [...requirements].sort((a, b) =>
		String(a._id).localeCompare(String(b._id))
	);
	for (const r of added) {
		const name = names.get(String(r.requiredSetId));
		if (!name) {
			continue;
		}
		const list = out.get(String(r.setId)) ?? [];
		if (!list.includes(name)) {
			list.push(name);
		}
		out.set(String(r.setId), list);
	}
	return out;
}
