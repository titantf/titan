// A contract task in the hub's shape (goal, progress, staff wording or null,
// and the Titan Law rule the site writes its sentence from). Shared by the
// contracts hub (hub-runs.ts) and the guild contract cards (#1655).

import type { HubTask } from "@hype/contracts/contracts-hub";
import { LawModuleModel } from "@hype/db";

import type { Reader } from "../../../lib/read-ahead";
import { taskLaw } from "../../game/challenges-contracts/bot-tasks";
import type { TaskRow } from "../../game/challenges-contracts/contract-info";
import { bonusCentsOf } from "../../game/challenges-contracts/steps";
import { ruleOf } from "./hub-parts";

/** What the rules of some tasks need: module codes and their descriptions. */
export interface TaskRules {
	/** Public description by module code. */
	descriptions: Map<string, string>;
	/** Module code by law module id. */
	modules: Map<string, string>;
}

export interface ModuleRow {
	_id: unknown;
	code: string;
	description?: string | null;
}

export const moduleRows = (ids: readonly string[]): Promise<ModuleRow[]> =>
	LawModuleModel.find({ _id: { $in: ids } }, { code: 1, description: 1 })
		.lean<ModuleRow[]>()
		.exec();

/**
 * Code and description come from the same rows: one read (#1459). `read`: that
 * read, when the caller has begun it.
 */
export async function taskRules(
	tasks: readonly TaskRow[],
	read: Reader<ModuleRow> = (ids) => moduleRows([...ids].map(String))
): Promise<TaskRules> {
	const ids = new Set(
		tasks.flatMap((t) => (t.lawModuleId ? [String(t.lawModuleId)] : []))
	);
	if (ids.size === 0) {
		return { descriptions: new Map(), modules: new Map() };
	}
	const rows = await read(ids);
	return {
		descriptions: new Map(rows.map((r) => [r.code, r.description ?? ""])),
		modules: new Map(rows.map((r) => [String(r._id), r.code])),
	};
}

export function hubTaskOf(t: TaskRow, rules: TaskRules): HubTask {
	const module = rules.modules.get(String(t.lawModuleId)) ?? "";
	const { filter, text } = taskLaw(t, module);
	const bonusCents = bonusCentsOf(t);
	return {
		...(bonusCents > 0 ? { bonusCents } : {}),
		goal: Math.max(0, Math.floor(t.goal ?? 0)),
		id: String(t._id),
		label: text.trim() ? text : null,
		progress: Math.max(0, Math.floor(t.progress ?? 0)),
		rule: ruleOf(module, filter, rules.descriptions),
	};
}
