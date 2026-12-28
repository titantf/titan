// 30 Waves challenges (#950): one checklist per Adventure mission (6 waves each,
// 30 together) and for On Titan, plus the
// pack-wide milestones (`milestones`, shared by every 30-wave map through
// game/custom/mvm/challenges/wave30-milestones.cfg). Names here must match
// the configs. `all_adventures` is awarded by the server (`auto`), once a
// player has finished all five Adventure episodes.
import type { MvmChallengeMission } from "./mvm-challenges";

const ADVENTURE_EPISODES = ["ep1", "ep2", "ep3", "ep4", "ep5"] as const;

/**
 * Challenges each of these missions has: finish it from wave 1, without a
 * failed wave (W), and its giants. A run that starts past wave 1 or jumps a
 * wave never counts for these or for the wave milestones.
 */
const missionChallenges = {
	finish: { desc: "Finish the mission from wave 1.", name: "Thirty Strong" },
	// On Titan's: the Adventure missions have their own below. It names its
	// mission, as a list can show it beside theirs (#3760).
	giant_hunter: {
		desc: "Kill 40 giants in the On Titan mission.",
		name: "Giant Hunter",
	},
	iron_wall: {
		desc: "Finish the mission from wave 1 without a failed wave.",
		name: "Iron Wall",
		win: true,
	},
} as const;

/** Missions whose `finish` counts towards `all_adventures`. */
export const WAVE30_ADVENTURES = ADVENTURE_EPISODES.map((ep) => `adv_${ep}`);

const adventure = (n: number): MvmChallengeMission => ({
	challenges: {
		...missionChallenges,
		// Adventure 1 has two giants, and the Easy missions of the others about 20.
		giant_hunter: {
			desc:
				n === 1
					? "Kill both giant bosses: Indiadan Heavy in wave 3 and Super Fastest Scout in wave 5."
					: "Kill 15 giants.",
			name: "Giant Hunter",
		},
		tank_buster: { desc: "Destroy 5 tanks.", name: "Tank Buster" },
	},
	maps: [`mvm_adventure_of_30wave_ep${n}`],
	name: `Adventure ${n}`,
});

export const WAVE30_MISSIONS = {
	adv_ep1: adventure(1),
	adv_ep2: adventure(2),
	adv_ep3: adventure(3),
	adv_ep4: adventure(4),
	adv_ep5: adventure(5),
	milestones: {
		challenges: {
			all_adventures: {
				auto: true,
				desc: "Finish all five Adventure episodes.",
				name: "Adventurer",
			},
			clean_streak: {
				desc: "Clear 5 waves in a row with no RED deaths.",
				name: "Five Clean",
			},
			kill_copyplayer: {
				desc: "Kill a Copy Player robot.",
				name: "Mirror Breaker",
			},
			kill_swat: { desc: "Kill a SWAT robot.", name: "SWAT Down" },
			kill_wizard: { desc: "Kill a Wizard robot.", name: "Spellbreaker" },
			wave_10: {
				desc: "Reach wave 10 from wave 1, on a mission with 30 waves.",
				name: "Wave 10",
			},
			wave_20: {
				desc: "Reach wave 20 from wave 1, on a mission with 30 waves.",
				name: "Wave 20",
			},
			wave_30: {
				desc: "Reach wave 30 from wave 1, on a mission with 30 waves.",
				name: "Wave 30",
			},
		},
		// The last four have the milestones only (#2444).
		maps: [
			"mvm_adventure_of_30wave_",
			"mvm_on_titan",
			"mvm_30wave_of_the_dead",
			"mvm_5gorge_cp",
			"mvm_coaltownxma",
			"mvm_decoyxma",
		],
		name: "Milestones",
		popfile: "30wave",
	},
	// mvm_on_titan with its 30-wave popfile only (mvm_on_titan_adv_30wave).
	on_titan: {
		challenges: {
			...missionChallenges,
			boss_rush: {
				desc: "Kill Titanium Fortress, Death Reactor, King Steelpound and Legendary Samurai Zengai.",
				name: "Boss Rush",
			},
		},
		maps: ["mvm_on_titan"],
		name: "On Titan",
		popfile: "30wave",
	},
} satisfies Record<string, MvmChallengeMission>;
