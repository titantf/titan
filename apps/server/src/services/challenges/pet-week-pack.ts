// Pet Week (titantf/titan#2592): a free campaign for a week in January 2027,
// shown on the website and in the game with its start and its end. The first
// goal pays an egg, so a player without a pet can do the other three. The
// server counts those three by itself (./pet-tasks.ts); titan-law counts the
// minutes of the first. Nothing here makes anybody stronger in a fight.
//
// Rewards are paid the moment a goal or the pack is finished, so nothing is
// left to claim when it closes. The `challenges-ensure-season-pack` job makes
// it once; after that it is staff's, like any other campaign. Kept apart from
// SEASON_PACKS, whose challenges are all sent by game plugins
// (scripts/game/season-challenges.test.ts).
import { PLAY_ACTIVE } from "./mode-modules";
import type { SeasonPack } from "./season-pack";

/** Store items of the rewards (legacy ids). */
const XP_ITEM = 2302;
const GEMS_ITEM = 2303;
const ROBO_SANDVICH = 14_205;
const COMMON_PET_EGG = 14_208;

/** Made for this week from the pets' own pictures (public/art/pets/CREDITS.md). */
const PICTURE = "/art/pets/pet-week.webp";

export const PET_WEEK: SeasonPack = {
	banner: PICTURE,
	category: "Pets",
	challenges: [
		{
			description: "Play for 120 minutes on any server, not AFK.",
			module: PLAY_ACTIVE,
			name: "Warm the Egg",
			points: 120,
			rewards: [{ itemLegacyId: COMMON_PET_EGG, quantity: 1 }],
		},
		{
			description: "Hatch a pet egg of any kind.",
			module: "pet_hatch",
			name: "Hello, World",
			points: 1,
		},
		{
			description: "Play for 120 minutes with a pet, on any server.",
			module: "pet_play",
			name: "Walkies",
			points: 120,
		},
		{
			description: "Feed your pets 3 times, on the website or in the game.",
			module: "pet_feed",
			name: "Dinner Time",
			points: 3,
		},
	],
	description:
		"A week for pets. Play to get a Common Pet Egg, hatch it, take your pet into the game and feed it. Finish all four for 10,000 XP, 500 Gems and 2 Robo-Sandvich.",
	// Midnight at the end of 9 January in Singapore.
	expiresAt: new Date("2027-01-09T16:00:00Z"),
	image: PICTURE,
	key: "pet-week-2027-01",
	name: "Pet Week",
	plusMonths: 0,
	rewards: [
		{ itemLegacyId: XP_ITEM, quantity: 10_000 },
		{ itemLegacyId: GEMS_ITEM, quantity: 500 },
		{ itemLegacyId: ROBO_SANDVICH, quantity: 2 },
	],
	// Midnight at the start of 3 January in Singapore, as New Year 2027 closes.
	unlockAt: new Date("2027-01-02T16:00:00Z"),
};
