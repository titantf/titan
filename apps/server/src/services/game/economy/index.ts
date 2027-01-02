// Game domain: economy — owned by the economy domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts):
// - counter prefixes `xp` (base milli-XP → reward kernel) and `stat`;
// - events `economy.breakthrough` (XP for streaks, #150), `economy.loot` and
//   `economy.rebirth` (the in-game rebirth confirm, services/rebirth);
// - the XP boost provider and the level-up rewards hook of the reward kernel;
// - snapshot sections `wallet`, `stats` (+ rev watches on Profile), `season`
//   (+ rev watch on season_players), `limits` and the server section `boosts`.
//
// Time-based rewards (§6.1): subscribes to the play time of players-chat with
// `onPlaytimeCount` (that domain owns the `playtime` prefix) and converts the
// connected seconds (`total`, AFK included, #799) into gems, lucky coins and
// "Time Played" XP. The worn pet hears of the same seconds first (./pet-playtime,
// #1608), so what they pay out already knows whether the player is AFK.
import {
	BoostsSectionSchema,
	DayLimitsSectionSchema,
	economyBreakthrough,
	economyLoot,
	economyRebirth,
	SeasonSectionSchema,
	StatsSectionSchema,
	WalletSectionSchema,
} from "@hype/game-contract";

import { rebirthInGame } from "../../rebirth/rebirth";
import { regionOwnerXpBoost } from "../../titles/xp-boost";
import { countWelcomePlay, earlyStart } from "../../welcome-boost/start";
import { loadDayLimits } from "../core/day-limits";
import { registerEarlyRead } from "../core/early-reads";
import {
	registerCounterPrefix,
	registerEvent,
	registerRevWatch,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { registerLevelUpHook, registerXpBoostProvider } from "../core/rewards";
import { onPlaytime } from "../players-chat";
import { onPlaytimeCount } from "../players-chat/playtime";
import {
	buildBoostsSection,
	economyXpBoost,
	UNBOOSTED_REASONS,
} from "./boosts";
import { applyBreakthrough } from "./breakthroughs";
import { doubleXpBoost, FIXED_REASONS } from "./double-xp";
import { countEggPlay } from "./egg-drops";
import { countItemPlay } from "./item-play";
import { grantLevelUpRewards } from "./levelup";
import { applyLoot } from "./loot";
import { earlyPets } from "./pet-perks";
import { countPetPlay } from "./pet-playtime";
import { petXpBoost } from "./pet-xp";
import { applyPlaytimeRewards } from "./playtime";
import {
	addSeasonPlaytime,
	applyAmountCounters,
	applyStatCounters,
	applyXpCounters,
} from "./progress";
import { loadSeasonSection } from "./season";
import { countStadiumPlay, stadiumXpBoost } from "./stadium-play";

export {
	PARTY_PACK_ACTIVE_MESSAGE,
	PARTY_PACK_FUNCTION,
	PARTY_PACK_SECONDS,
	startPartyPack,
} from "./party-pack";
export { hangPinata, unhangPinata } from "./pinata";
export { applyPlaytimeRewards } from "./playtime";

// Daily tokens are retired (#1000): stored, but not sent to the game.
const WALLET_FIELDS = ["credits", "gems", "luckycoins"];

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
	registerCounterPrefix("amount", (ctx, entries, window) =>
		applyAmountCounters(ctx, entries, window)
	);
	registerEvent(economyBreakthrough, (ctx, payload) =>
		applyBreakthrough(ctx, payload)
	);
	registerEvent(economyLoot, (ctx, payload) => applyLoot(ctx, payload));
	registerEvent(economyRebirth, (ctx, payload) => rebirthInGame(ctx, payload));
	// Before the rewards below: it decides whether the pet's perks count (#1608).
	onPlaytimeCount(countPetPlay);
	// A chance of a pet egg, with the luck of the pet they wear (#2001).
	onPlaytimeCount((ctx, input) => countEggPlay(ctx, input));
	// The items they wear gain levels (#300).
	onPlaytimeCount(countItemPlay);
	// The pets in the stadium of the map get a little food from its holder (#6994).
	onPlaytimeCount(countStadiumPlay);
	// AFK seconds count in full (#799).
	onPlaytimeCount(applyPlaytimeRewards);
	// Season time played (#472): red and blu seconds, spectators excluded.
	onPlaytime(async (ctx, { team }) => {
		await addSeasonPlaytime(ctx, team);
	});
	// A new player's starting credits, after the first active minutes (#1716).
	onPlaytime(countWelcomePlay);
	// Looked up before the transaction of a report with play time (#1459).
	registerEarlyRead(earlyPets);
	registerEarlyRead(earlyStart);

	registerXpBoostProvider(economyXpBoost, UNBOOSTED_REASONS);
	// A region owner's bonus, on top of the boosts above (services/titles).
	registerXpBoostProvider(regionOwnerXpBoost, UNBOOSTED_REASONS);
	registerXpBoostProvider(petXpBoost, UNBOOSTED_REASONS);
	// The holder of the pet stadium of the map, and their guild (#6994).
	registerXpBoostProvider(stadiumXpBoost, UNBOOSTED_REASONS);
	// The Double XP cheat code, on top of every boost above (#264).
	registerXpBoostProvider(doubleXpBoost, FIXED_REASONS);
	registerLevelUpHook(grantLevelUpRewards);

	registerSnapshotSection("wallet", {
		load: ({ profile }) =>
			Promise.resolve(
				profile
					? WalletSectionSchema.parse({
							credits: int(profile.credits),
							gems: int(profile.gems),
							luckycoins: int(profile.luckycoins),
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
	registerSnapshotSection("limits", {
		load: ({ steamId }) => loadDayLimits(steamId),
		schema: DayLimitsSectionSchema,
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
	// XP of a new season (row insert) reach the game. The season's stats are in
	// no section: they are written with every batch of a server, and each one
	// made it ask for the section of every player again (#3454).
	registerRevWatch({
		collection: "season_players",
		fields: ["xp"],
		keyOf: profileKey,
		sections: ["season"],
	});
}
