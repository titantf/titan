// The game modes of the Multi-Mod server (game/custom/hub/map-cfg), for staff
// to import in the panel (titantf/titan#690). They come from a generated file
// (scripts/game/multi-mod-modes.ts, `bun run docs:gen`). An import only creates
// game modes: it changes none that is there and puts none in a template, so no
// server plays anything else because of it.
import {
	type ConfigContent,
	packsClash,
} from "@hype/contracts/staff-server-configs";
import type {
	MultiModImport,
	MultiModItem,
	MultiModList,
	MultiModMode,
} from "@hype/contracts/staff-server-multi-mod";
import { MULTI_MOD_MODES } from "@hype/contracts/staff-server-multi-mod.generated";
import { ServerConfigModel } from "@hype/db";

import { isDomainError } from "../../../lib/errors";
import { createPack } from "../configs";
import { type LogSave, PACK_NAME_TAKEN } from "./shared";

type Existing = Pick<ConfigContent, "matches" | "name"> & { key: string };

const existingModes = () =>
	ServerConfigModel.find({ kind: "pack" })
		.select("key matches name")
		.sort({ _id: 1 })
		.lean<Existing[]>();

/**
 * The game mode staff already have for one of the files: it has its name, or
 * one of its maps when staff gave it another name.
 */
function existingFor(mode: MultiModMode, packs: readonly Existing[]) {
	const name = mode.name.toLowerCase();
	return (
		packs.find((pack) => pack.name.toLowerCase() === name) ??
		packs.find((pack) => packsClash(pack, mode)) ??
		null
	);
}

function toItem(mode: MultiModMode, packs: readonly Existing[]): MultiModItem {
	const existing = existingFor(mode, packs);
	return {
		existing: existing ? { key: existing.key, name: existing.name } : null,
		leftOut: mode.leftOut,
		mapCount: mode.maps.length,
		matches: mode.matches,
		name: mode.name,
		pluginCount: mode.plugins.length,
		settingCount: mode.settings.length,
	};
}

export async function listMultiMod(): Promise<MultiModList> {
	const packs = await existingModes();
	return { items: MULTI_MOD_MODES.map((mode) => toItem(mode, packs)) };
}

/** False when somebody else made a game mode with this name just now. */
async function create(
	{ leftOut: _leftOut, ...content }: MultiModMode,
	log: LogSave
): Promise<boolean> {
	try {
		await createPack(content, (action, session) =>
			log(`${action} from the Multi-Mod files`, session)
		);
		return true;
	} catch (error) {
		if (isDomainError(error) && error.code === PACK_NAME_TAKEN.code) {
			return false;
		}
		throw error;
	}
}

/**
 * Create every game mode of the files that is not there yet. Each is a save of
 * its own, so an import that stops halfway goes on where it was when it runs
 * again.
 */
export async function importMultiMod(log: LogSave): Promise<MultiModImport> {
	const packs = await existingModes();
	const created: string[] = [];
	for (const mode of MULTI_MOD_MODES) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction at a time
		if (!existingFor(mode, packs) && (await create(mode, log))) {
			created.push(mode.name);
		}
	}
	return { created, ...(await listMultiMod()) };
}
