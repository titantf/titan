import type {
	ActiveQuest,
	QuestSummary,
	QuestsResponse,
} from "@hype/contracts/progression";

import { formatCount } from "../contract-math";
import type { UnifiedContract } from "../unified";
import { unifiedId } from "../unified";
import { contract } from "./shared";

const QUESTS_HREF = "/quests";

function base(q: QuestSummary) {
	return {
		detailHref: QUESTS_HREF,
		difficulty: q.hard ? ("hard" as const) : null,
		goal: Math.max(0, q.points),
		id: unifiedId("quest", q.id),
		objective: q.description || "Quest",
		source: "quest" as const,
		title: q.points > 0 ? `${formatCount(q.points)} point quest` : "Quest",
		unit: "points",
	};
}

/** A quest you hold: progress is synced from the game servers. */
export const fromActiveQuest = (q: ActiveQuest): UnifiedContract =>
	contract({
		...base(q),
		progress: q.progress,
		status: q.points > 0 && q.progress >= q.points ? "done" : "active",
	});

/** A quest from the gallery: it can drop while you play. */
export const fromGalleryQuest = (q: QuestSummary): UnifiedContract =>
	contract({
		...base(q),
		action: { kind: null, label: "Drops while you play" },
		status: "available",
	});

/**
 * Active quests, then the gallery (minus the ones you already hold and the
 * ones switched off in game). Signed out, `active` is null.
 */
export function fromQuests(res: QuestsResponse): UnifiedContract[] {
	const active = res.active ?? [];
	const held = new Set(active.map((q) => q.id));
	return [
		...active.map(fromActiveQuest),
		...res.gallery
			.filter((q) => q.enabled && !held.has(q.id))
			.map(fromGalleryQuest),
	];
}
