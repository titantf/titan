// Objectives of one game mode (@hype/contracts/game-modes) and the arcade
// and pet tasks the website counts (@hype/contracts/arcade-tasks, #989;
// @hype/contracts/pets/tasks, #2592) need a row in law_modules like every other
// objective: contract tasks and challenges point at it. The
// `law-ensure-mode-modules` job adds the missing ones; a text staff changed
// stays.
import { ARCADE_TASK_RULES } from "@hype/contracts/arcade-tasks";
import { GAME_MODE_OBJECTIVES } from "@hype/contracts/game-modes";
import { LEGEND_COUNT } from "@hype/contracts/legends-hunt";
import { PET_TASK_RULES } from "@hype/contracts/pets/tasks";
import { LawModuleModel } from "@hype/db";

/** The objective of the MvM pack steps (./mvm-packs.ts, #1482). */
export const MVM_STEP = "mvm_step";

/**
 * Objectives nothing counts any more: contracts turned in (#1751). Their rows
 * stay for the old challenges that name them; staff cannot pick them.
 */
export const RETIRED_MODULES: readonly string[] = ["contract_turnin"];

/** A New Year fireworks show (./new-year-pack.ts, #1684; LAW_NEWYEAR_SHOW). */
export const NEWYEAR_SHOW = "newyear_show";

/** What the First steps ask of a new player (./first-steps-pack.ts, #2089). */
export const OPEN_INVENTORY = "open_inventory";
export const PLAY_ACTIVE = "play_active";

const DESCRIPTIONS: Readonly<Record<string, string>> = {
	[MVM_STEP]:
		"A goal of a Machine Attacks, 30 Waves or Hellburg mission. The server makes these steps; nothing else counts them.",
	[NEWYEAR_SHOW]:
		"On a server during one of the hourly New Year fireworks shows, AFK or not. One point per show.",
	[OPEN_INVENTORY]: "The inventory opened in the game with !inv.",
	[PLAY_ACTIVE]:
		"A full minute on a team in the game while not AFK. Counts in every mode, on idle servers too.",
	collect_gargoyle:
		"A stone gargoyle collected. One comes up on the map every 8 to 12 minutes during Halloween.",
	collect_tombstone:
		"A tombstone collected. One comes up on the map every 8 to 12 minutes during Halloween.",
	damage_skeleton:
		"Damage dealt to Halloween skeletons, up to the health they have left.",
	defeat_merasmus: "Merasmus defeated. Everyone on the server counts it.",
	defeat_monoculus: "MONOCULUS defeated. Everyone on the server counts it.",
	destroy_australium:
		"An Australium robot destroyed, or an assist. In MvM and on the servers special robots visit; staff test robots do not count.",
	destroy_cursed:
		"A Cursed robot destroyed, or an assist. In MvM and on the servers special robots visit; staff test robots do not count.",
	destroy_overclocked:
		"An Overclocked robot destroyed, or an assist. In MvM and on the servers special robots visit; staff test robots do not count.",
	kill_skeleton: "Kill a skeleton",
	supply_chest: "A supply chest searched.",
	supply_drop_fragment: "A supply drop fragment picked up.",
	win_trivia:
		"A right answer in the quiz of a team contract that earns the player the reward. One point per quiz.",
	...Object.fromEntries(
		Array.from({ length: LEGEND_COUNT }, (_, i) => [
			`destroy_legend_${i + 1}`,
			`Legend ${i + 1} of the loaded roster destroyed, for everyone who hurt it there. One from a Legend Egg counts, staff test spawns do not.`,
		])
	),
	...Object.fromEntries(
		Object.entries(GAME_MODE_OBJECTIVES).map(([code, o]) => [
			code,
			o.description,
		])
	),
	...Object.fromEntries(
		Object.entries(ARCADE_TASK_RULES).map(([code, r]) => [code, r.description])
	),
	...Object.fromEntries(
		Object.entries(PET_TASK_RULES).map(([code, r]) => [code, r.description])
	),
};

export async function ensureModeModules(): Promise<{ created: string[] }> {
	const codes = Object.keys(DESCRIPTIONS);
	const have = new Set(
		await LawModuleModel.distinct("code", { code: { $in: codes } })
	);
	const created = codes.filter((code) => !have.has(code));
	await Promise.all(
		created.map((code) =>
			LawModuleModel.updateOne(
				{ code },
				{
					$setOnInsert: {
						description: DESCRIPTIONS[code] ?? "",
						special: "-",
					},
				},
				{ upsert: true }
			)
		)
	);
	return { created };
}
