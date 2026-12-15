// Game domain: presentation-gamemodes — owned by the presentation-gamemodes domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts, after the foundation):
// - events `cosmetics.set`, `plus.set`, `plus.lostTrails.copy` (class
//   settings, per-key last-write-wins), `dodgeball.kill`, `dodgeball.speed`,
//   `mvm.wave`, `mvm.mission.complete`, `legend.wave.lost`, `legend.killed`
//   (class progress) and `seasonal.boss.defeated` (class value, reward kernel);
// - the `legend:<legendId>` counter prefix (Defeat the 7 Legends, ./legends.ts);
// - the public snapshot sections `cosmetics`, `plus`, `dodgeball`;
// - the server sections `dodgeball` (world record) and `seasonal` (holidays);
// - rev watches so website edits of cosmetics / Titan+ fields / dodgeball
//   ratings reach the game (§7.2).
// The XP reasons `pageCollected`, `escaped`, `tribute` are declared in the
// contract and credited by economy's `xp` counter prefix. Read endpoints live
// in routes/game/domains/presentation-gamemodes.ts.
import {
	CosmeticsSectionSchema,
	cosmeticsSet,
	DodgeballSectionSchema,
	DodgeballServerSectionSchema,
	dodgeballKill,
	dodgeballSpeed,
	legendKilled,
	legendWaveLost,
	mvmMissionComplete,
	mvmWave,
	PlusSectionSchema,
	plusLostTrailsCopy,
	plusSet,
	SeasonalServerSectionSchema,
	seasonalBossDefeated,
} from "@hype/game-contract";

import {
	registerCounterPrefix,
	registerEvent,
	registerRevWatch,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { applyCosmeticsSet, loadCosmetics } from "./cosmetics";
import {
	applyDodgeballKill,
	applyDodgeballSpeed,
	dodgeballBody,
	dodgeballRecords,
} from "./dodgeball";
import {
	applyLegendCounters,
	applyLegendKilled,
	applyLegendWaveLost,
} from "./legends";
import { applyMvmMissionComplete, applyMvmWave } from "./mvm";
import { applyLostTrailsCopy, applyPlusSet, loadPlus } from "./plus";
import { applyBossDefeated, seasonalSection } from "./seasonal";

export { popfileSuffix } from "./mvm";

let registered = false;

const steamIdOf = (doc: Record<string, unknown>) =>
	typeof doc.steamId === "string" ? { steamId: doc.steamId } : null;

/** Register the presentation-gamemodes domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;

	registerEvent(cosmeticsSet, (ctx, p) => applyCosmeticsSet(ctx, p));
	registerEvent(plusSet, (ctx, p) => applyPlusSet(ctx, p));
	registerEvent(plusLostTrailsCopy, (ctx, p) => applyLostTrailsCopy(ctx, p));
	registerEvent(dodgeballKill, (ctx, p) => applyDodgeballKill(ctx, p));
	registerEvent(dodgeballSpeed, (ctx, p) => applyDodgeballSpeed(ctx, p));
	registerEvent(mvmWave, (ctx, p) => applyMvmWave(ctx, p));
	registerEvent(mvmMissionComplete, (ctx, p) =>
		applyMvmMissionComplete(ctx, p)
	);
	registerEvent(seasonalBossDefeated, (ctx, p) => applyBossDefeated(ctx, p));
	registerEvent(legendWaveLost, (ctx, p) => applyLegendWaveLost(ctx, p));
	registerEvent(legendKilled, (ctx, p) => applyLegendKilled(ctx, p));
	registerCounterPrefix("legend", applyLegendCounters);

	registerSnapshotSection("cosmetics", {
		load: ({ steamId }) => loadCosmetics(steamId),
		schema: CosmeticsSectionSchema,
	});
	registerSnapshotSection("plus", {
		load: ({ steamId, profile }) => loadPlus(steamId, profile),
		schema: PlusSectionSchema,
	});
	registerSnapshotSection("dodgeball", {
		load: ({ profile }) => Promise.resolve(dodgeballBody(profile)),
		schema: DodgeballSectionSchema,
	});

	registerServerSection("dodgeball", {
		load: async () => {
			const { season, worldRecord } = await dodgeballRecords();
			return { season, worldRecord };
		},
		schema: DodgeballServerSectionSchema,
	});
	registerServerSection("seasonal", {
		load: () => Promise.resolve(seasonalSection()),
		schema: SeasonalServerSectionSchema,
	});

	registerRevWatch({
		collection: "game_cosmetics",
		keyOf: steamIdOf,
		sections: ["cosmetics", "plus"],
	});
	registerRevWatch({
		collection: "profiles",
		fields: [
			"customTitle",
			"customTitleColor",
			"trailColor",
			"trailType",
			"gameSettings.targetHudColor",
		],
		keyOf: steamIdOf,
		sections: ["plus"],
	});
	registerRevWatch({
		collection: "profiles",
		fields: [
			"stats.srDodgeballS2",
			"stats.shDodgeballS2",
			"stats.speedDodgeballS2",
		],
		keyOf: steamIdOf,
		sections: ["dodgeball"],
	});
}
