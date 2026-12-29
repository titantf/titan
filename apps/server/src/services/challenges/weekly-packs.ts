// Weekly packs, Week 11 on (titantf/titan#751, part 3): seven goals each, on
// one theme, that players can finish on the servers that are up: Mann vs.
// Machine, and an idle server, where play moves goals but gives no XP of its
// own. Every goal pays XP by itself and the pack pays gems. Week 11 is free
// from the first day. The packs after it are live too, for the players who
// unlock them early with gems (gem-unlock.ts), and get free for everyone a
// week apart (`freeAt`, midnight UTC). They never end. The season pack job
// (`challenges-ensure-season-pack`, season-pack.ts) makes each one once; after
// that it is staff's, like any other campaign.
//
// Weeks 11 to 15 are here, later ones in a file per month. What a new week
// needs (#1908, checked by weekly-packs.test.ts): the next number and the
// Thursday after the last one, a theme no week had, five kinds of goals or
// more, at most two that only ask for waves, another mix than the eight weeks
// before it, and its own picture with a line in the CREDITS.md next to it.
import type { LawFilter } from "@hype/game-contract";

import type { SeasonPack } from "./season-pack";
import { ANY_ENEMY, MVM, ROBOTS, week } from "./weekly-pack";
import { FEBRUARY_2027 } from "./weekly-packs-2027-02";

const GHOST_TOWN_MAP: LawFilter = {
	maps: {
		any: [
			{ caseSensitive: false, match: "contains", pattern: "mvm_ghost_town" },
		],
	},
	v: 1,
};

const WEEK_11 = week({
	challenges: [
		{
			description: "Win 12 waves of Mann vs. Machine.",
			filter: MVM,
			module: "win_wave",
			name: "Hold the Line",
			points: 12,
		},
		{
			description: "Play 20 waves of Mann vs. Machine to the end, won or lost.",
			module: "play_wave",
			name: "Back in Line",
			points: 20,
		},
		{
			description: "Eliminate 500 robots in Mann vs. Machine.",
			filter: { ...MVM, target: ROBOTS },
			module: "kill",
			name: "Scrap Metal",
			points: 500,
		},
		{
			description: "Complete 2 Mann vs. Machine missions.",
			filter: MVM,
			module: "complete_mission",
			name: "Tour of Duty",
			points: 2,
		},
		{
			description: "Make 3 Sentry Busters blow up.",
			module: "sentrybuster_detonate",
			name: "Bomb Disposal",
			points: 3,
		},
		{
			description: "Set 150 robots on fire in Mann vs. Machine.",
			filter: { ...MVM, target: ROBOTS },
			module: "ignite",
			name: "Overheated",
			points: 150,
		},
		{
			description: "Pick up 30 health kits in Mann vs. Machine.",
			filter: MVM,
			module: "use_healthkit",
			name: "Spare Parts",
			points: 30,
		},
	],
	line: "The robots are back, and they brought Sentry Busters.",
	number: 11,
	theme: "Robot Riot",
});

export const WEEK_12 = week({
	challenges: [
		{
			description: "Heal 20,000 health for your team.",
			module: "heal",
			name: "House Call",
			points: 20_000,
		},
		{
			description: "Assist in eliminating 60 players or robots, in any mode.",
			filter: ANY_ENEMY,
			module: "assist",
			name: "Second Opinion",
			points: 60,
		},
		{
			description: "Pick up 40 health kits.",
			module: "use_healthkit",
			name: "Self Care",
			points: 40,
		},
		{
			description: "Put out 5 burning teammates.",
			module: "extinguish",
			name: "Burn Ward",
			points: 5,
		},
		{
			description: "Deploy 10 banners as Soldier.",
			module: "deploy_banner",
			name: "Morale Boost",
			points: 10,
		},
		{
			description: "Play 10 waves of Mann vs. Machine to the end, won or lost.",
			module: "play_wave",
			name: "On Call",
			points: 10,
		},
		{
			description: "Play for 2 hours on any server.",
			module: "play_time",
			name: "Night Shift",
			points: 120,
		},
	],
	freeAt: "2026-12-31T00:00:00Z",
	line: "Look after your team: heal, assist and keep everyone standing.",
	number: 12,
	theme: "Field Hospital",
});

const WEEK_13 = week({
	challenges: [
		{
			description: "Eliminate 200 robots in Ghost Town.",
			filter: { ...GHOST_TOWN_MAP, target: ROBOTS },
			module: "kill",
			name: "Ghost in the Machine",
			points: 200,
		},
		{
			description: "Win 5 waves in Ghost Town.",
			filter: GHOST_TOWN_MAP,
			module: "win_wave",
			name: "Until Dawn",
			points: 5,
		},
		{
			description: "Deal 5,000 damage with headshots.",
			module: "headshot_damage",
			name: "Between the Eyes",
			points: 5000,
		},
		{
			description: "Set 75 players or robots on fire, in any mode.",
			filter: ANY_ENEMY,
			module: "ignite",
			name: "Light in the Dark",
			points: 75,
		},
		{
			description: "Eliminate 250 players or robots, in any mode.",
			filter: ANY_ENEMY,
			module: "kill",
			name: "Things That Go Bump",
			points: 250,
		},
		{
			description: "Assist in eliminating 40 players or robots, in any mode.",
			filter: ANY_ENEMY,
			module: "assist",
			name: "Don't Split Up",
			points: 40,
		},
		{
			description: "Play for 2 hours on any server.",
			module: "play_time",
			name: "Past Midnight",
			points: 120,
		},
	],
	freeAt: "2027-01-07T00:00:00Z",
	line: "Ghost Town, fire and a long night: stay close to your team.",
	number: 13,
	theme: "After Dark",
});

const WEEK_14 = week({
	challenges: [
		{
			description: "Complete 2 Mann vs. Machine missions.",
			filter: MVM,
			module: "complete_mission",
			name: "The Big Score",
			points: 2,
		},
		{
			description: "Deal 50,000 damage to robots in Mann vs. Machine.",
			filter: { ...MVM, target: ROBOTS },
			module: "damage",
			name: "Smash and Grab",
			points: 50_000,
		},
		{
			description: "Open 2 supply chests on a server.",
			module: "supply_chest",
			name: "X Marks the Spot",
			points: 2,
		},
		{
			description: "Collect $2,500 in Mann vs. Machine.",
			filter: MVM,
			module: "collect_money",
			name: "Loose Change",
			points: 2500,
		},
		{
			description: "Place 2 bounties on other players.",
			module: "place_bounty",
			name: "Wanted",
			points: 2,
		},
		{
			description: "Finish 2 contracts from the board.",
			module: "finish_job",
			name: "Odd Jobs",
			points: 2,
		},
		{
			description: "Win 10 waves of Mann vs. Machine.",
			filter: MVM,
			module: "win_wave",
			name: "Guard the Vault",
			points: 10,
		},
	],
	freeAt: "2027-01-14T00:00:00Z",
	line: "Missions, money, chests and bounties: bring a bigger bag.",
	number: 14,
	theme: "Treasure Hunt",
});

/**
 * The casino week (titantf/titan#388). The names are casino games, the goals
 * are played on the servers: luck and gambling games never count toward a
 * contract (./arcade-pack.ts).
 */
const WEEK_15 = week({
	challenges: [
		{
			description: "Finish 1 contract from the board.",
			module: "finish_job",
			name: "Beginner's Luck",
			points: 1,
		},
		{
			description: "Destroy 21 giant robots in Mann vs. Machine.",
			filter: { ...MVM, target: { ...ROBOTS, giant: true } },
			module: "kill",
			name: "Blackjack",
			points: 21,
		},
		{
			description: "Collect $5,000 in Mann vs. Machine.",
			filter: MVM,
			module: "collect_money",
			name: "High Roller",
			points: 5000,
		},
		{
			description: "Place 3 bounties on other players.",
			module: "place_bounty",
			name: "High Stakes",
			points: 3,
		},
		{
			description: "Play 15 waves of Mann vs. Machine to the end, won or lost.",
			module: "play_wave",
			name: "Full House",
			points: 15,
		},
		{
			description: "Complete 2 Mann vs. Machine missions.",
			filter: MVM,
			module: "complete_mission",
			name: "Double or Nothing",
			points: 2,
		},
		{
			description: "Open 3 supply chests on a server.",
			module: "supply_chest",
			name: "Jackpot",
			points: 3,
		},
	],
	freeAt: "2027-01-21T00:00:00Z",
	line: "Giants, bounties and supply chests: the house does not always win.",
	number: 15,
	theme: "Casino Night",
});

/** Every weekly pack, in order. A new month adds its list at the end. */
export const WEEKLY_PACKS: readonly SeasonPack[] = [
	WEEK_11,
	WEEK_12,
	WEEK_13,
	WEEK_14,
	WEEK_15,
	...FEBRUARY_2027,
];
