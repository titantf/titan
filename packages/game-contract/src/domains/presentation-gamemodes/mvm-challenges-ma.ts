// Machine Attacks challenges (#934), ep1 to ep16b. Detection lives in
// game/custom/mvm/challenges/<map>.cfg; names here must match the configs.
// Each episode has its ordinary steps first (`normal`: the missions, bosses
// and the finish, done by playing it through) and then its hard ones (#1482).
// ep10 on is in ./mvm-challenges-ma-late.ts.
import type { MvmChallengeMission } from "./mvm-challenges";
import { MA_LATE_MISSIONS } from "./mvm-challenges-ma-late";
import { ma } from "./mvm-challenges-ma-mission";

export const MA_MISSIONS = {
	ep1: ma(
		"ep1",
		"Machine Attacks",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			giant_boss: {
				desc: "Defeat the Giant Soldier Boss.",
				name: "Boss Down",
			},
			sewer_route: {
				desc: "Fight your way through the sewer.",
				name: "Sewer Route",
			},
		},
		{
			bare_knuckle_boss: {
				desc: "Land the final blow on the Giant Soldier Boss with a melee weapon.",
				name: "Bare-knuckle Boss",
			},
			blade_bearers: {
				desc: "Every RED player picks up the sword on Spy's secret route before the boss falls.",
				name: "Blade Bearers",
				win: true,
			},
			disarm_the_demoknights: {
				desc: "Get 10 melee kills on Demoknights.",
				name: "Disarm the Demoknights",
			},
			spys_secret_way: {
				desc: "Open Spy's secret button, then win without killing the boss.",
				name: "Spy's Secret Way",
			},
		}
	),
	ep2: ma(
		"ep2",
		"Escape",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			generator: {
				desc: "Charge the generator.",
				name: "Full Power",
			},
			laser_gate: {
				desc: "Open the laser gate.",
				name: "Lasers Off",
			},
			stone_wall: {
				desc: "Break through the stone wall.",
				name: "Wall Breaker",
			},
		},
		{
			outrun_the_tank: {
				desc: "Break the stone wall with nobody crushed by the tank.",
				name: "Outrun the Tank",
			},
			perfect_laser_code: {
				desc: "Open the laser gate without touching a wrong control.",
				name: "Perfect Laser Code",
			},
			sap_dont_sneak: {
				desc: "Destroy all 5 sentries before reaching the sentry room.",
				name: "Sap, Don't Sneak",
			},
			untouched_generator: {
				desc: "Charge the generator without the robots ever starting a capture.",
				name: "Untouched Generator",
				win: true,
			},
		}
	),
	ep3: ma(
		"ep3",
		"To a New Place",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			missile: {
				desc: "Destroy the missile.",
				name: "Missile Down",
			},
		},
		{
			car_crusher: {
				desc: "Break all 3 cars before the missile.",
				name: "Car Crusher",
			},
			giant_slayers: { desc: "Kill 4 giants.", name: "Giant Slayers" },
			missile_sprint: {
				desc: "Shoot down the missile before any giant spawns.",
				name: "Missile Sprint",
				win: true,
			},
		}
	),
	ep4: ma(
		"ep4",
		"Reaper",
		{
			controls: {
				desc: "Take all 3 controls in mission 3.",
				name: "In Control",
			},
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			jakete: {
				desc: "Defeat Jakete.",
				name: "Jakete Down",
			},
			mission_2_boss: {
				desc: "Defeat mission 2's boss.",
				name: "Cymanic Down",
			},
		},
		{
			code_breaker: {
				desc: "Crack the third control code with no wrong answer.",
				name: "Code Breaker",
				win: true,
			},
			power_trio: {
				desc: "Take all 3 controls within 90 seconds of mission 3 starting.",
				name: "Power Trio",
			},
			reap_the_reaper: {
				desc: "Finish mission 2's Reaper with no RED deaths.",
				name: "Reap the Reaper",
			},
			strike_out_jakete: {
				desc: "Beat Jakete within 4 minutes of mission 4 starting.",
				name: "Strike out Jakete",
			},
		}
	),
	ep5: ma(
		"ep5",
		"Into the Deep",
		{
			elevator: {
				desc: "Survive the elevator crash.",
				name: "Going Down",
			},
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			twins: {
				desc: "Defeat both Pyro bosses.",
				name: "Twins Down",
			},
		},
		{
			lights_out: {
				desc: "Break the light with nobody killed by the sparks.",
				name: "Lights Out",
			},
			pyro_twins: {
				desc: "Kill both Pyro bosses within 30 seconds of stopping the drill.",
				name: "Pyro Twins",
			},
			safe_descent: {
				desc: "No RED deaths from the descent's start to the crash.",
				name: "Safe Descent",
			},
			spelunker: {
				desc: "Find the hidden trigger, set off the hidden bomb and press the hidden button before the finish.",
				name: "Spelunker",
				win: true,
			},
		}
	),
	ep6: ma(
		"ep6",
		"The Mastermind",
		{
			bannai: {
				desc: "Defeat Bannai.",
				name: "Bannai Down",
			},
			boss_door: {
				desc: "Reach the boss door together.",
				name: "Knock Knock",
			},
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			gate_button: {
				desc: "Unlock the gate button.",
				name: "Gate Crasher",
			},
		},
		{
			bomb_squad: {
				desc: "Break the bomb within 30 seconds of the last boss phase.",
				name: "Bomb Squad",
			},
			escape_artist: {
				desc: "Reach the escape platform before the countdown runs out.",
				name: "Escape Artist",
				win: true,
			},
			samurai_duel: {
				desc: "Kill Bannai with the Half-Zatoichi.",
				name: "Samurai Duel",
			},
			survive_the_finale: {
				desc: "No RED deaths between the third and fourth boss phases.",
				name: "Survive the Finale",
			},
		}
	),
	ep7: ma(
		"ep7",
		"The Trial",
		{
			dynamite: {
				desc: "Place all 3 dynamite.",
				name: "Short Fuse",
			},
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			trial: {
				desc: "Pass the trial.",
				name: "Trial Passed",
			},
		},
		{
			demolition_run: {
				desc: "Place all 3 dynamite within 60 seconds of finding them.",
				name: "Demolition Run",
			},
			giant_gauntlet: {
				desc: "Pass the final trial with at most 3 RED deaths.",
				name: "Giant Gauntlet",
				win: true,
			},
			out_snipe_duvada: {
				desc: "Finish Duvada with a headshot.",
				name: "Out-snipe Duvada",
			},
		}
	),
	ep8: ma(
		"ep8",
		"The Waves",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			hack_46: {
				desc: "Hold out until the hack reaches 46%.",
				name: "Halfway In",
			},
			hack_90: {
				desc: "Hold out until the hack reaches 90%.",
				name: "Almost There",
			},
			spencer: {
				desc: "Defeat Spencer.",
				name: "Spencer Down",
			},
		},
		{
			iron_gate: {
				desc: "Reach the finale without the tank relay ever firing.",
				name: "Iron Gate",
				win: true,
			},
			reapers_gauntlet: {
				desc: "Beat all 4 Spencer phases with no RED deaths.",
				name: "Reaper's Gauntlet",
			},
			upgrade_recall: {
				desc: "Kill 8 Upgraded robots.",
				name: "Upgrade Recall",
			},
		}
	),
	ep9: ma(
		"ep9",
		"The Battle Ships",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			three_ships: {
				desc: "Outlast the three battle ships.",
				name: "Ship Shape",
			},
		},
		{
			everyone_lands: {
				desc: "Every living RED player reaches the final area.",
				name: "Everyone Lands",
				win: true,
			},
			never_wiped: {
				desc: "Reach the final area without the robots ever winning.",
				name: "Never Wiped",
			},
		}
	),
	...MA_LATE_MISSIONS,
} satisfies Record<string, MvmChallengeMission>;
