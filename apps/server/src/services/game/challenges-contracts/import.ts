// One-off, idempotent backfill of the contract and challenge catalogues after
// the legacy MySQL → MongoDB migration (docs/game/ARCHITECTURE.md §11.3, §17;
// run by `bun run --cwd apps/server game:backfill`). It never runs from a
// plugin.
//
// The generic migration (`packages/migrate`) keeps legacy columns that no
// `*LegacyTableMap` names under `legacyExtra.<column>`. The game plugin
// columns of these tables land there and are turned into the game models:
//
// - `job` (`name`, `description`, `author`, `level`, `score`, `timelimit`)
//   → `Contract.name/description` (when empty) + `GameContractMeta`.
// - `job_task` templates (`name`, `points`, `law_module`, `law_parameters`,
//   `law_gamemode`, `law_map`) → `ContractTask.description/goal/lawModuleId/
//   data/filter` (rows without `runId` only).
// - `challenge_community` (`law_module`, `challenge_module_parameters`,
//   `challenge_module_gamemode`, `challenge_module_map`) → `GameCommunityLaw`.
// - `challenge` → `Challenge.filter` from its mapped `parameters`/`map`.
//
// `job_reward` needs no backfill: `gameChallengesContractsLegacyTableMap`
// maps it onto `GameContractReward` directly.
import {
	ChallengeModel,
	CommunityChallengeModel,
	ContractModel,
	ContractTaskModel,
	GameCommunityLawModel,
	GameContractMetaModel,
	LawModuleModel,
} from "@hype/db";
import {
	legacyBehaviourChanges,
	parseLegacyLawParameters,
} from "@hype/game-contract";

import type { ObjectId } from "../core/types";

type Extra = Record<string, unknown>;

export interface ContractsImportReport {
	/**
	 * Distinct legacy parameter strings whose filter behaves differently than
	 * in legacy (`placement|aliveCount: <parameters>`, §16.2 I22).
	 */
	behaviourChanges: string[];
	challengeFilters: number;
	communityLaws: number;
	contracts: number;
	/** Rows whose `law_module` matches no imported LawModule (legacy ids). */
	missingModule: string[];
	tasks: number;
	/** Unknown legacy parameter tokens, for manual review. */
	unknownTokens: string[];
}

const str = (value: unknown): string =>
	value === null || value === undefined ? "" : String(value).trim();

const int = (value: unknown, min: number, max: number, fallback: number) => {
	const n = Math.floor(Number(value));
	return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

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

export async function importContractDefs(): Promise<ContractsImportReport> {
	const modules = await lawModulesByLegacyId();
	const unknown = new Set<string>();
	const changes = new Set<string>();
	const report: ContractsImportReport = {
		behaviourChanges: [],
		challengeFilters: 0,
		communityLaws: 0,
		contracts: 0,
		missingModule: [],
		tasks: 0,
		unknownTokens: [],
	};
	const moduleOf = (x: Extra, what: string) => {
		const m = modules.get(str(x.law_module));
		if (!m && str(x.law_module) !== "") {
			report.missingModule.push(`${what}:${str(x.law_module)}`);
		}
		return m;
	};
	const filterOf = (parameters: unknown, map: unknown, gamemode: unknown) => {
		const parsed = parseLegacyLawParameters(
			str(parameters),
			str(map),
			str(gamemode)
		);
		for (const token of parsed.unknown) {
			unknown.add(token);
		}
		for (const change of legacyBehaviourChanges(str(parameters))) {
			changes.add(`${change}: ${str(parameters)}`);
		}
		return parsed.filter;
	};

	// job → Contract display text + GameContractMeta
	for await (const c of ContractModel.collection.find<{
		_id: ObjectId;
		description?: string;
		legacyExtra: Extra;
		name?: string;
	}>(
		{ legacyExtra: { $type: "object" } },
		{ projection: { description: 1, legacyExtra: 1, name: 1 } }
	)) {
		const x = c.legacyExtra;
		const set: Record<string, string> = {};
		if (!c.name && str(x.name)) {
			set.name = str(x.name);
		}
		if (!c.description && str(x.description)) {
			set.description = str(x.description);
		}
		if (Object.keys(set).length > 0) {
			await ContractModel.updateOne({ _id: c._id }, { $set: set });
		}
		await GameContractMetaModel.updateOne(
			{ contractId: c._id },
			{
				$set: {
					author: str(x.author),
					level: int(x.level, 0, 5, 1),
					scoreGoal: int(x.score, 0, Number.MAX_SAFE_INTEGER, 0),
					timeLimitSeconds: int(x.timelimit, 0, Number.MAX_SAFE_INTEGER, 0),
				},
			},
			{ upsert: true }
		);
		report.contracts += 1;
	}

	// job_task templates → ContractTask law data
	for await (const t of ContractTaskModel.collection.find<{
		_id: ObjectId;
		description?: string;
		legacyExtra: Extra;
	}>(
		{ legacyExtra: { $type: "object" }, runId: { $in: [null] } },
		{ projection: { description: 1, legacyExtra: 1 } }
	)) {
		const x = t.legacyExtra;
		const module = moduleOf(x, "job_task");
		const data = {
			gamemode: str(x.law_gamemode),
			map: str(x.law_map),
			parameters: str(x.law_parameters),
		};
		await ContractTaskModel.updateOne(
			{ _id: t._id },
			{
				$set: {
					data,
					description: t.description || str(x.name),
					filter: filterOf(data.parameters, data.map, data.gamemode),
					goal: int(x.points, 0, Number.MAX_SAFE_INTEGER, 0),
					lawModuleId: module?._id ?? null,
				},
			}
		);
		report.tasks += 1;
	}

	// challenge_community → GameCommunityLaw
	for await (const cc of CommunityChallengeModel.collection.find<{
		_id: ObjectId;
		legacyExtra: Extra;
	}>(
		{ legacyExtra: { $type: "object" } },
		{ projection: { legacyExtra: 1 } }
	)) {
		const x = cc.legacyExtra;
		const module = moduleOf(x, "challenge_community");
		if (!module) {
			continue;
		}
		await GameCommunityLawModel.updateOne(
			{ challengeId: cc._id },
			{
				$set: {
					filter: filterOf(
						x.challenge_module_parameters,
						x.challenge_module_map,
						x.challenge_module_gamemode
					),
					module: module.code,
				},
			},
			{ upsert: true }
		);
		report.communityLaws += 1;
	}

	// challenge → Challenge.filter (parameters/map are mapped columns)
	for await (const ch of ChallengeModel.collection.find<{
		_id: ObjectId;
		map?: string;
		parameters?: string;
	}>({ filter: { $in: [null] } }, { projection: { map: 1, parameters: 1 } })) {
		const res = await ChallengeModel.updateOne(
			{ _id: ch._id, filter: { $in: [null] } },
			{ $set: { filter: filterOf(ch.parameters, ch.map, "") } }
		);
		report.challengeFilters += res.modifiedCount;
	}

	report.unknownTokens = [...unknown].sort();
	report.behaviourChanges = [...changes].sort();
	return report;
}
