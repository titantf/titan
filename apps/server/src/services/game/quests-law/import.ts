// One-off, idempotent backfill of the quest catalogue after the legacy MySQL →
// MongoDB migration (docs/game/ARCHITECTURE.md §11.3, §17; run by
// `bun run --cwd apps/server game:backfill`). It never runs from a plugin.
//
// The generic migration (`packages/migrate`) maps the website columns of the
// legacy `quest` table onto `Quest` and keeps every other column under
// `legacyExtra.<column>`. The game plugin columns it does not know end up
// there: `law_module`, `quest_module_parameters`, `quest_module_map`,
// `quest_module_gamemode`, `quest_type`, `quest_removed`. This module turns
// them into `GameQuestDef` (law code, gamemode category, retired flag) and the
// normalised `Quest.filter`. Without it, imported quests have no law code and
// never progress, and the drop pool is empty. `importMissionDefs` (below)
// does the same for the team mission pool (`GameMissionDef`).
import {
	GameMissionDefModel,
	GameQuestDefModel,
	LawModuleModel,
	MvmMissionCompletionModel,
	QuestModel,
} from "@hype/db";
import {
	legacyBehaviourChanges,
	parseLegacyLawParameters,
} from "@hype/game-contract";

import type { ObjectId } from "../core/types";

interface LegacyRow {
	_id: ObjectId;
	legacyExtra?: Record<string, unknown>;
}

export interface QuestImportReport {
	/**
	 * Quests whose filter behaves differently than in legacy
	 * (`<legacyId>:placement|aliveCount`, §16.2 I22), for content review.
	 */
	behaviourChanges: string[];
	/** GameQuestDef rows written (inserted or updated). */
	defs: number;
	/** Quest.filter values written (only quests without a filter). */
	filters: number;
	/** Quests whose `law_module` matches no imported LawModule. */
	missingModule: number[];
	/** Quests with legacy plugin columns. */
	quests: number;
	/** Unknown legacy parameter tokens, for manual review. */
	unknownTokens: string[];
}

const str = (value: unknown): string =>
	value === null || value === undefined ? "" : String(value).trim();

const truthy = (value: unknown): boolean =>
	value === true || (value !== false && Number(value) > 0);

/** LawModule `_id` and code by legacy `module_id`. */
async function lawModulesByLegacyId(): Promise<
	Map<string, { _id: ObjectId; code: string }>
> {
	const rows = await LawModuleModel.find(
		{ legacyId: { $ne: null } },
		{ code: 1, legacyId: 1 }
	).lean<{ _id: ObjectId; code: string; legacyId: number | string }[]>();
	return new Map(rows.map((r) => [String(r.legacyId), r]));
}

export async function importQuestDefs(): Promise<QuestImportReport> {
	const modules = await lawModulesByLegacyId();
	const report: QuestImportReport = {
		behaviourChanges: [],
		defs: 0,
		filters: 0,
		missingModule: [],
		quests: 0,
		unknownTokens: [],
	};
	const unknown = new Set<string>();
	const cursor = QuestModel.collection.find<
		LegacyRow & { filter?: unknown; legacyId?: number | string }
	>(
		{ legacyExtra: { $type: "object" } },
		{ projection: { filter: 1, legacyExtra: 1, legacyId: 1 } }
	);
	for await (const quest of cursor) {
		const x = quest.legacyExtra ?? {};
		report.quests += 1;
		const module = modules.get(str(x.law_module));
		if (!module) {
			report.missingModule.push(Number(quest.legacyId ?? 0));
		}
		const parsed = parseLegacyLawParameters(
			str(x.quest_module_parameters),
			str(x.quest_module_map),
			str(x.quest_module_gamemode)
		);
		for (const change of legacyBehaviourChanges(
			str(x.quest_module_parameters)
		)) {
			report.behaviourChanges.push(`${str(quest.legacyId)}:${change}`);
		}
		for (const token of parsed.unknown) {
			unknown.add(token);
		}
		const def = {
			code: module?.code ?? "",
			lawModuleId: module?._id ?? null,
			retired: truthy(x.quest_removed),
			type: str(x.quest_type),
		};
		// Match the current values too, so an unchanged def is not rewritten
		// (no updatedAt bump) and a re-run reports 0 changes.
		const same = await GameQuestDefModel.exists({
			questId: quest._id,
			...def,
		});
		if (!same) {
			await GameQuestDefModel.updateOne(
				{ questId: quest._id },
				{ $set: def },
				{ upsert: true }
			);
			report.defs += 1;
		}
		if (quest.filter === undefined || quest.filter === null) {
			const set = await QuestModel.updateOne(
				{ _id: quest._id, filter: { $in: [null] } },
				{ $set: { filter: parsed.filter } }
			);
			report.filters += set.modifiedCount;
		}
	}
	report.unknownTokens = [...unknown].sort();
	return report;
}

/* --------------------------------- missions --------------------------------- */
//
// The game plugin's team mission pool lives in a legacy table also named
// `mission` (`id`, `name`, `points`, `score`, `law_module`, `enabled`,
// `gamemode`, `map`, `law_parameters`; titan/mission/function.sp). The website
// schema inferred `mission` as the classic MvM completion table, so
// `statsLegacyTableMap.mission` sends whatever the dump holds under that name
// to `mvm_mission_completions`. The two shapes share no column, so the
// migration keeps every team-mission column under `legacyExtra` (and the
// required completion fields stay empty). This step recognises those rows by
// shape, turns them into `GameMissionDef` (key `legacy-<id>`), then removes
// the misplaced copy so it does not pollute the MvM statistics. Real MvM
// completions (with a `steamId`) are never touched. When the dump holds the
// MvM completion table instead, nothing matches and the step is a no-op.
// Since the stage 2 import (8 Dec 2026) @hype/migrate maps the team mission
// shape straight to GameMissionDef with the same key (mappings/stage2.ts), so
// this step only repairs databases imported before it.

export interface MissionImportReport {
	/** GameMissionDef rows written (inserted or updated). */
	defs: number;
	/** Team-mission rows found in `mvm_mission_completions`. */
	found: number;
	/** Rows whose `law_module` matches no imported LawModule (kept for a re-run). */
	missingModule: number[];
	/** Misplaced rows removed from `mvm_mission_completions`. */
	removed: number;
	/** Unknown legacy parameter tokens, for manual review. */
	unknownTokens: string[];
}

/** Mongo filter for a team-mission row misplaced into the completion collection. */
export const MISPLACED_TEAM_MISSION_FILTER = {
	"legacyExtra.law_module": { $exists: true },
	"legacyExtra.name": { $exists: true },
	steamId: { $in: [null, ""] },
} as const;

const int = (value: unknown, fallback: number): number => {
	const n = Math.trunc(Number(value));
	return Number.isFinite(n) ? n : fallback;
};

/** JSON with sorted keys, to compare stored and computed defs. */
function canonical(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map(canonical).join(",")}]`;
	}
	if (value && typeof value === "object" && !(value instanceof Date)) {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, v]) => v !== undefined)
			.sort(([a], [b]) => a.localeCompare(b));
		return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
	}
	return JSON.stringify(value ?? null);
}

export async function importMissionDefs(): Promise<MissionImportReport> {
	const modules = await lawModulesByLegacyId();
	const report: MissionImportReport = {
		defs: 0,
		found: 0,
		missingModule: [],
		removed: 0,
		unknownTokens: [],
	};
	const unknown = new Set<string>();
	const completions = MvmMissionCompletionModel.collection;
	const cursor = completions.find<LegacyRow & { legacyId?: number | string }>(
		MISPLACED_TEAM_MISSION_FILTER,
		{ projection: { legacyExtra: 1, legacyId: 1 } }
	);
	for await (const row of cursor) {
		const x = row.legacyExtra ?? {};
		const id = int(row.legacyId ?? x.id, 0);
		report.found += 1;
		const module = modules.get(str(x.law_module));
		if (!(module && id > 0)) {
			report.missingModule.push(id);
			continue;
		}
		const parsed = parseLegacyLawParameters(str(x.law_parameters));
		for (const token of parsed.unknown) {
			unknown.add(token);
		}
		const key = `legacy-${id}`;
		const def = {
			code: module.code,
			// The legacy pool only drew `enabled = 1`; a missing column means enabled.
			enabled:
				x.enabled === undefined || x.enabled === null || truthy(x.enabled),
			filter: parsed.filter,
			gamemode: str(x.gamemode),
			lawModuleId: module._id,
			legacyId: id,
			map: str(x.map),
			name: str(x.name) || `Mission ${id}`,
			points: Math.max(1, int(x.points, 1)),
			score: Math.max(0, int(x.score, 0)),
		};
		const current = await GameMissionDefModel.findOne(
			{ key },
			{
				code: 1,
				enabled: 1,
				filter: 1,
				gamemode: 1,
				lawModuleId: 1,
				legacyId: 1,
				map: 1,
				name: 1,
				points: 1,
				score: 1,
			}
		).lean<Record<string, unknown>>();
		const { _id: _ignored, ...stored } = current ?? {};
		if (!current || canonical(stored) !== canonical(def)) {
			await GameMissionDefModel.updateOne(
				{ key },
				{ $set: def },
				{ runValidators: true, upsert: true }
			);
			report.defs += 1;
		}
		const removed = await completions.deleteOne({
			_id: row._id,
			...MISPLACED_TEAM_MISSION_FILTER,
		});
		report.removed += removed.deletedCount;
	}
	report.unknownTokens = [...unknown].sort();
	return report;
}
