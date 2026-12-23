// Machine Attacks challenges, ep10 to ep16b: the second half of
// ./mvm-challenges-ma.ts, with the same rules.
import type { MvmChallengeMission } from "./mvm-challenges";
import { CLEAN_SWEEP, ma, UNTOUCHABLE } from "./mvm-challenges-ma-mission";

export const MA_LATE_MISSIONS = {
	ep10: ma(
		"ep10",
		"Death Ahead",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			krizauba: {
				desc: "Defeat KrizaUba.",
				name: "KrizaUba Down",
			},
			titan_robot: {
				desc: "Defeat the Titan Robot.",
				name: "Titan Down",
			},
		},
		{
			clean_sweep: CLEAN_SWEEP,
			mind_the_fan: {
				desc: "Finish the map with nobody killed by the fan.",
				name: "Mind the Fan",
				win: true,
			},
		}
	),
	ep10b: ma(
		"ep10b",
		"Hell",
		{
			channels: {
				desc: "Clear all seven of Merasmus's levels.",
				name: "Channel Surfer",
			},
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			merasmus: {
				desc: "Reach Merasmus.",
				name: "Meet the Wizard",
			},
		},
		{
			back_door: { desc: "Find the secret back door.", name: "Back Door" },
			hex_the_keeper: {
				desc: "Kill the Keeper with a spell.",
				name: "Hex the Keeper",
			},
			seven_channels: {
				desc: "Clear all seven levels without using the secret.",
				name: "Seven Channels",
				win: true,
			},
		}
	),
	ep11: ma(
		"ep11",
		"We Are Back",
		{
			capture: {
				desc: "Capture the control point.",
				name: "Point Taken",
			},
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			weak_point: {
				desc: "Break the glass on the boss's weak point.",
				name: "Weak Point",
			},
		},
		{
			garbage_day: {
				desc: "Finish the map without the lost relay ever firing.",
				name: "Garbage Day",
				win: true,
			},
			no_port_hopping: {
				desc: "Beat Tinke Soldier within 60 seconds of it spawning.",
				name: "No Port Hopping",
			},
			titan_slayer: { desc: "Kill 3 Titans.", name: "Titan Slayer" },
		}
	),
	ep12: ma(
		"ep12",
		"The Rebel Robot",
		{
			escape: {
				desc: "Escape before the base blows up.",
				name: "Out of Time",
			},
			finish: {
				desc: "Defeat Metalgen.",
				name: "Mission Complete",
			},
		},
		{
			clean_sweep: CLEAN_SWEEP,
			repo_man: {
				desc: "Fill the final counter within 10 minutes of the wave starting.",
				name: "Repo Man",
				win: true,
			},
		}
	),
	ep12b1: ma(
		"ep12b1",
		"Bumper Cars 1",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
		},
		{
			convoy: {
				desc: "4 or more RED players reach the finish together.",
				name: "Convoy",
				win: true,
			},
			party_of_six: {
				desc: "Fill the April Fools counter.",
				name: "Party of Six",
			},
		}
	),
	ep12b2: ma(
		"ep12b2",
		"Bumper Cars 2",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
		},
		{
			beat_the_clock: {
				desc: "Finish within 3 minutes of the start.",
				name: "Beat the Clock",
				win: true,
			},
			clean_sweep: CLEAN_SWEEP,
		}
	),
	ep12b3: ma(
		"ep12b3",
		"Bumper Cars 3",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
		},
		{
			everyone_is_here: {
				desc: "Every RED player touches the finish.",
				name: "Everyone Is Here",
				win: true,
			},
			lumberjack_proof: {
				desc: "Finish the map with nobody killed by a tree.",
				name: "Lumberjack-Proof",
			},
		}
	),
	ep13: ma(
		"ep13",
		"Dust",
		{
			city: {
				desc: "Reach the city.",
				name: "City Limits",
			},
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			maha: {
				desc: "Defeat Maha.",
				name: "Maha Down",
			},
			mission_1: {
				desc: "Clear mission 1.",
				name: "Too Strong",
			},
		},
		{
			bridge_burner: {
				desc: "Beat all 4 Maha forms within 8 minutes of the boss fight starting.",
				name: "Bridge Burner",
				win: true,
			},
			fight_fire_with_fire: {
				desc: "Finish Maha's last form with the Phlogistinator or the Manmelter.",
				name: "Fight Fire with Fire",
			},
			stay_grounded: {
				desc: "No RED deaths from Maha's second death to the third.",
				name: "Stay Grounded",
			},
		}
	),
	ep14: ma(
		"ep14",
		"Welcome to Mann City",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			mission_1: {
				desc: "Complete mission 1: capture your first outpost.",
				name: "First Outpost",
			},
			mission_2: {
				desc: "Complete mission 2: destroy the battle ship.",
				name: "Ship Sinker",
			},
			mission_3: {
				desc: "Complete mission 3: collect all the parts.",
				name: "Spare Parts",
			},
			mission_4: {
				desc: "Complete mission 4: collect all the ingredients.",
				name: "Potion Shopping",
			},
			mission_5: {
				desc: "Complete mission 5: get the robot's information.",
				name: "Data Recovery",
			},
		},
		{
			bad_luck: { desc: "Kill 10 Luck or Bad robots.", name: "Bad Luck" },
			clean_sweep: { ...CLEAN_SWEEP, win: true },
			untouchable: UNTOUCHABLE,
		}
	),
	ep15: ma(
		"ep15",
		"The Way to the Main Base",
		{
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
			mission_1: {
				desc: "Complete mission 1: capture your first outpost.",
				name: "New Base",
			},
			mission_2: {
				desc: "Complete mission 2: collect the satellite, the fuel gas and the power energies.",
				name: "Gathering",
			},
			mission_3: {
				desc: "Complete mission 3: stop the tank convoy.",
				name: "Tank Convoy",
			},
			mission_4: {
				desc: "Complete mission 4: destroy the robot portals.",
				name: "Portal Closed",
			},
			mission_5: {
				desc: "Complete mission 5: free the Robot Soldier.",
				name: "Prison Break",
			},
		},
		{
			champions_rules: {
				desc: "Finish Champion(Reaper) with a melee weapon.",
				name: "Champion's Rules",
			},
			convoy_breaker: {
				desc: "Destroy the last convoy tank before any tank drops its bomb.",
				name: "Convoy Breaker",
				win: true,
			},
			reaper_hunt: {
				desc: "Kill 4 different Reapers.",
				name: "Reaper Hunt",
			},
		}
	),
	ep16: ma(
		"ep16",
		"Final Fight!",
		{
			controllers: {
				desc: "Start all 3 controllers together.",
				name: "All Together",
			},
			elevator: {
				desc: "Get the elevator running.",
				name: "Lift Off",
			},
			find_gray: {
				desc: "Find Gray Mann.",
				name: "Found You",
			},
			finish: {
				desc: "Finish the episode.",
				name: "Mission Complete",
			},
		},
		{
			clean_sweep: { ...CLEAN_SWEEP, win: true },
			untouchable: UNTOUCHABLE,
		}
	),
	ep16b: ma(
		"ep16b",
		"The Gray Arena",
		{
			enter_arena: {
				desc: "Enter the Gray Arena.",
				name: "Into the Arena",
			},
			finish: {
				desc: "Defeat Gray Mann.",
				name: "Mission Complete",
			},
			gray_half: {
				desc: "Bring Gray Mann down to half health.",
				name: "Half the Mann",
			},
			win_arena: {
				desc: "Win the arena.",
				name: "Arena Champion",
			},
		},
		{
			clean_sweep: { ...CLEAN_SWEEP, win: true },
			reaper_reunion: {
				desc: "Kill one of each Reaper clone.",
				name: "Reaper Reunion",
			},
			untouchable: UNTOUCHABLE,
		}
	),
} satisfies Record<string, MvmChallengeMission>;
