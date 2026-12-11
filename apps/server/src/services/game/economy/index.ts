// Game domain: economy — owned by the economy domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts):
// - counter prefixes `xp` (base milli-XP → reward kernel) and `stat`;
// - event `economy.loot`;
// - the XP boost provider and the level-up rewards hook of the reward kernel;
// - snapshot sections `wallet`, `stats` (+ rev watches on Profile), `season`
//   (+ rev watch on season_players) and the server section `boosts`.
//
// Time-based rewards (§6.1): subscribes to the players-chat `onPlaytime`
// listener (that domain owns the `playtime` prefix) and converts the non-AFK
// team seconds (`total - afk`) into gems, lucky coins and "Time Played" XP;
// AFK seconds earn the AFK share (`AFK_RULES.keepPct`) of the time XP only.
import {
	BoostsSectionSchema,
	economyLoot,
	SeasonSectionSchema,
	StatsSectionSchema,
	WalletSectionSchema,
} from "@hype/game-contract";

import { regionOwnerXpBoost } from "../../titles/xp-boost";
import {
	registerCounterPrefix,
	registerEvent,
	registerRevWatch,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { registerLevelUpHook, registerXpBoostProvider } from "../core/rewards";
import { onPlaytime } from "../players-chat";
import { buildBoostsSection, economyXpBoost } from "./boosts";
import { grantLevelUpRewards } from "./levelup";
import { applyLoot } from "./loot";
import { applyPlaytimeRewards } from "./playtime";
import { applyStatCounters, applyXpCounters } from "./progress";
import { loadSeasonSection } from "./season";

export { applyPlaytimeRewards, type PlaytimeRewardSummary } from "./playtime";

const WALLET_FIELDS = ["credits", "gems", "luckycoins", "tokens"];

const int = (v: unknown) =>
	typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0;

let registered = false;

/** Register the economy domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;

	registerCounterPrefix("xp", (ctx, entries) => applyXpCounters(ctx, entries));
	registerCounterPrefix("stat", (ctx, entries, window) =>
		applyStatCounters(ctx, entries, window)
	);
	registerEvent(economyLoot, (ctx, payload) => applyLoot(ctx, payload));
	onPlaytime(async (ctx, { afk, total, window }) => {
		await applyPlaytimeRewards(ctx, { active: total - afk, afk }, window);
	});

	registerXpBoostProvider(economyXpBoost);
	// A region owner's bonus, on top of the boosts above (services/titles).
	registerXpBoostProvider(regionOwnerXpBoost);
	registerLevelUpHook(grantLevelUpRewards);

	registerSnapshotSection("wallet", {
		load: ({ profile }) =>
			Promise.resolve(
				profile
					? WalletSectionSchema.parse({
							credits: int(profile.credits),
							gems: int(profile.gems),
							luckycoins: int(profile.luckycoins),
							tokens: int(profile.tokens),
						})
					: null
			),
	});
	registerSnapshotSection("stats", {
		load: ({ profile }) => {
			const s = (profile?.stats ?? {}) as Record<string, unknown>;
			return Promise.resolve(
				profile
					? StatsSectionSchema.parse({
							assists: int(s.assists),
							deaths: int(s.deaths),
							kills: int(s.kills),
							questsCompleted: int(s.questsCompleted),
							robotAssists: int(s.robotAssists),
							robotDeaths: int(s.robotDeaths),
							robotKills: int(s.robotKills),
							roundsWon: int(s.roundsWon),
						})
					: null
			);
		},
	});
	registerSnapshotSection("season", {
		load: ({ steamId }) => loadSeasonSection(steamId),
		// The loader answers null before the first season opens (as the section
		// description says); the plain schema rejected null, so the section was
		// UNAVAILABLE and the whole snapshot lost its ETag.
		schema: SeasonSectionSchema.nullable(),
	});
	registerServerSection("boosts", {
		load: ({ server }) => buildBoostsSection(server),
		schema: BoostsSectionSchema,
	});

	// Website-side balance/stat changes (purchases, trades, casino) reach the game.
	const profileKey = (doc: Record<string, unknown>) =>
		typeof doc.steamId === "string" ? { steamId: doc.steamId } : null;
	registerRevWatch({
		collection: "profiles",
		fields: WALLET_FIELDS,
		keyOf: profileKey,
		sections: ["wallet"],
	});
	registerRevWatch({
		collection: "profiles",
		fields: ["stats"],
		keyOf: profileKey,
		sections: ["stats"],
	});
	// Season XP from the website (EXP packs, collection book) and the first
	// XP of a new season (row insert) reach the game.
	registerRevWatch({
		collection: "season_players",
		keyOf: profileKey,
		sections: ["season"],
	});
}
