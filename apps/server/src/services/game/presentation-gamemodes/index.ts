// Game domain: presentation-gamemodes — owned by the presentation-gamemodes domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts, after the foundation):
// - events `cosmetics.set`, `plus.set`, `plus.lostTrails.copy` (class
//   settings, per-key last-write-wins), `dodgeball.kill`, `dodgeball.speed`,
//   `mvm.wave`, `mvm.wave.cash`, `mvm.mission.complete`, `legend.wave.lost`,
//   `legend.killed` (class progress) and `seasonal.boss.defeated` (class value, reward kernel);
// - `hunt.card.placed` (class progress) and `hunt.card.claim` (class value):
//   The Hunt (#387, ../../hunt/game.ts);
// - `deathrun.run` (class progress) and `deathrun.area` (class admin): Deathrun
//   times (#4164, ./deathrun.ts);
// - the `legend:<legendId>` counter prefix (Defeat the 7 Legends, ./legends.ts);
// - the public snapshot sections `cosmetics`, `plus`, `dodgeball`;
// - the server sections `dodgeball` (world record), `seasonal` (holidays, boss) and
//   `eventEffects` (timed events, ../../events/event-effects-schedule.ts);
// - a playtime listener that gives the Nukes of an armageddon event
//   (../../events/armageddon.ts);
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
	deathrunArea,
	deathrunRun,
	dodgeballKill,
	dodgeballSpeed,
	EventEffectsServerSectionSchema,
	huntCardClaim,
	huntCardPlaced,
	legendKilled,
	legendLoot,
	legendWaveLost,
	mvmChallengeComplete,
	mvmMissionComplete,
	mvmWave,
	mvmWaveCash,
	PlusSectionSchema,
	plusLostTrailsCopy,
	plusSet,
	SeasonalServerSectionSchema,
	seasonalBossDefeated,
} from "@hype/game-contract";
import { giveArmageddonNukes } from "../../events/armageddon";
import { eventEffectsFor } from "../../events/event-effects-schedule";
import { applyHuntCardClaim, applyHuntCardPlaced } from "../../hunt/game";
import { applyLegendLoot } from "../../legends/loot-life";
import {
	registerCounterPrefix,
	registerEvent,
	registerRevWatch,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { onPlaytime } from "../players-chat";
import { applyCosmeticsSet, loadCosmetics } from "./cosmetics";
import { applyDeathrunArea, applyDeathrunRun } from "./deathrun";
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
import { applyMvmMissionComplete, applyMvmWave, applyMvmWaveCash } from "./mvm";
import { applyMvmChallengeComplete } from "./mvm-challenges";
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
	registerEvent(mvmWaveCash, (ctx, p) => applyMvmWaveCash(ctx, p));
	registerEvent(mvmMissionComplete, (ctx, p) =>
		applyMvmMissionComplete(ctx, p)
	);
	registerEvent(mvmChallengeComplete, (ctx, p) =>
		applyMvmChallengeComplete(ctx, p)
	);
	registerEvent(seasonalBossDefeated, (ctx, p) => applyBossDefeated(ctx, p));
	registerEvent(legendWaveLost, (ctx, p) => applyLegendWaveLost(ctx, p));
	registerEvent(legendKilled, (ctx, p) => applyLegendKilled(ctx, p));
	registerEvent(legendLoot, (ctx, p) => applyLegendLoot(ctx, p));
	registerEvent(huntCardPlaced, (ctx, p) => applyHuntCardPlaced(ctx, p));
	registerEvent(huntCardClaim, (ctx, p) => applyHuntCardClaim(ctx, p));
	registerEvent(deathrunRun, (ctx, p) => applyDeathrunRun(ctx, p));
	registerEvent(deathrunArea, (ctx, p) => applyDeathrunArea(ctx, p));
	registerCounterPrefix("legend", applyLegendCounters);
	onPlaytime((ctx) => giveArmageddonNukes(ctx));

	registerSnapshotSection("cosmetics", {
		load: ({ steamId, profile }) => loadCosmetics(steamId, profile?.plusUntil),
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
		load: () => seasonalSection(),
		schema: SeasonalServerSectionSchema,
	});
	registerServerSection("eventEffects", {
		load: async ({ server }) => ({ list: await eventEffectsFor(server) }),
		schema: EventEffectsServerSectionSchema,
	});

	registerRevWatch({
		collection: "game_cosmetics",
		keyOf: steamIdOf,
		sections: ["cosmetics", "plus"],
	});
	// Titan+ skins and respawn effects show with Titan+ only. An end by the clock
	// writes nothing: ../core/plus-end-revs.ts.
	registerRevWatch({
		collection: "profiles",
		fields: ["plusUntil"],
		keyOf: steamIdOf,
		sections: ["cosmetics"],
	});
	// The look of the pet is on the Pet slot (#366); a pick on the website too.
	registerRevWatch({
		collection: "game_cosmetics",
		fields: ["petLook"],
		keyOf: steamIdOf,
		sections: ["loadout"],
	});
	registerRevWatch({
		collection: "profiles",
		fields: [
			"chatPrefixColor",
			"chatRainbowMessage",
			"chatRainbowName",
			"chatRainbowTag",
			"customTitle",
			"customTitleBlu",
			"customTitleBluColor",
			"customTitleColor",
			"customTitleRed",
			"customTitleRedColor",
			"joinMessage",
			"targetHudStatus",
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
