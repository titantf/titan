// The made-up players, hits and forced lines of Fort Fortune's fixture
// (./fortune-fixture). Development builds only.
import type { FortuneHit, FortunePlayer } from "@hype/contracts/fortune";
import type { FortuneBoardCore } from "@hype/contracts/fortune-board";
import { fortuneLevel } from "@hype/contracts/fortune-board";
import type { FortuneReels } from "@hype/contracts/fortune-catalog";
import { fortuneMap } from "@hype/contracts/fortune-catalog";

export type Rival = Pick<
	FortuneBoardCore,
	"coins" | "landmarks" | "mapIndex" | "mapsDone" | "shields"
> & { name: string; steamId: string };

/** Reels of `?line=`. */
export const FIXTURE_LINES: Record<string, FortuneReels> = {
	attack: ["rocket", "rocket", "rocket"],
	coins: ["coin", "coin", "rocket"],
	jackpot: ["australium", "australium", "australium"],
	none: ["rocket", "knife", "uber"],
	raid: ["knife", "knife", "knife"],
	shield: ["uber", "uber", "uber"],
	spins: ["sandvich", "sandvich", "sandvich"],
};

export const FIXTURE_ME = {
	name: "You (fixture)",
	steamId: "76561199999999990",
};

const stages = (...list: number[]) =>
	list.map((stage) => ({ damaged: false, stage }));

/** Made-up players: an open map, one behind an Uber, a friend and a beginner. */
export const fixtureRivals = (): Rival[] => [
	{
		coins: 9000,
		landmarks: stages(3, 2, 2, 1, 0),
		mapIndex: 1,
		mapsDone: 1,
		name: "Fixture Soldier",
		shields: 0,
		steamId: "76561199999999991",
	},
	{
		coins: 4200,
		landmarks: stages(3, 3, 1, 1, 1),
		mapIndex: 3,
		mapsDone: 3,
		name: "Fixture Medic",
		shields: 2,
		steamId: "76561199999999992",
	},
	{
		coins: 15_000,
		landmarks: stages(2, 2, 2, 0, 0),
		mapIndex: 0,
		mapsDone: 0,
		name: "Fixture Engineer",
		shields: 0,
		steamId: "76561199999999993",
	},
	{
		coins: 300,
		landmarks: stages(1, 0, 0, 0, 0),
		mapIndex: 0,
		mapsDone: 0,
		name: "Fixture Scout",
		shields: 1,
		steamId: "76561199999999994",
	},
];

export const fixtureCard = (rival: Rival): FortunePlayer => ({
	avatarUrl: "",
	level: fortuneLevel(rival.mapsDone),
	name: rival.name,
	steamId: rival.steamId,
});

/** Two hits waiting in the log: an attack and a raid, both open for revenge. */
export const fixtureHits = (
	mapIndex: number,
	attacker: Rival,
	raider: Rival
): FortuneHit[] => [
	{
		at: new Date(Date.now() - 20 * 60_000).toISOString(),
		blocked: false,
		by: fixtureCard(attacker),
		canRevenge: true,
		coinsLost: 0,
		id: "fixture-hit-1",
		kind: "attack",
		landmarkId: fortuneMap(mapIndex).landmarks[0]?.id ?? null,
		mapId: fortuneMap(mapIndex).id,
	},
	{
		at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
		blocked: false,
		by: fixtureCard(raider),
		canRevenge: true,
		coinsLost: 480,
		id: "fixture-hit-2",
		kind: "raid",
		landmarkId: null,
		mapId: fortuneMap(mapIndex).id,
	},
];
