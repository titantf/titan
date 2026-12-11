import type { MissionInfo, MvmDataset } from "@hype/contracts/stats";

import type { ContractDifficulty } from "../types";
import type { UnifiedContract } from "../unified";
import { unifiedId } from "../unified";
import { contract } from "./shared";

/** MvM difficulty (1 normal to 4+ expert) on the contract grades. */
export function missionDifficulty(level: number): ContractDifficulty | null {
	if (!(level > 0)) {
		return null;
	}
	if (level <= 1) {
		return "easy";
	}
	if (level === 2) {
		return "medium";
	}
	if (level === 3) {
		return "hard";
	}
	return "elite";
}

/** A Novus MvM mission: open to everyone; records live on its page. */
export function fromMission(
	m: MissionInfo,
	dataset: MvmDataset = "novus"
): UnifiedContract {
	const query = dataset === "novus" ? "?dataset=novus" : "";
	return contract({
		action: { kind: "open", label: "View mission" },
		detailHref: `/novus/missions/${encodeURIComponent(m.slug)}${query}`,
		difficulty: missionDifficulty(m.difficulty),
		id: unifiedId("mission", `${dataset}-${m.id}`),
		map: m.map || null,
		objective:
			m.waves > 0
				? `Clear all ${m.waves} ${m.waves === 1 ? "wave" : "waves"}`
				: "Clear the mission",
		source: "mission",
		status: "available",
		title: m.title || m.slug,
	});
}
