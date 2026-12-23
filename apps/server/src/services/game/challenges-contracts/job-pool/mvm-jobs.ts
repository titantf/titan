// Job pool: Mann vs. Machine jobs (#853). Machine Attacks has its own list
// (./machine-attacks-jobs.ts).
import {
	as,
	GIANTS,
	HEADSHOT,
	type JobSeed,
	job,
	MVM,
	ROBOTS,
	task,
} from "./seed-kit";

const mvm = { map: MVM };
const mvmRobots = { map: MVM, parameters: ROBOTS };
const mvmGiants = { map: MVM, parameters: GIANTS };

export const MVM_JOBS: readonly JobSeed[] = [
	job(
		"Morning Shift",
		1,
		"The hatch opens at six. So do they.",
		task("kill", 120, "Destroy # robots", mvmRobots)
	),
	job(
		"Scrap Yard",
		2,
		"Sort it by size once it stops moving.",
		task("kill", 400, "Destroy # robots", mvmRobots)
	),
	job(
		"Assembly Line",
		1,
		"They build them. You take them apart.",
		task("play_wave", 5, "Finish # waves", mvm),
		task("kill", 60, "Destroy # robots", mvmRobots)
	),
	job(
		"Recall Notice",
		3,
		"The whole product line is defective.",
		task("kill", 1000, "Destroy # robots", mvmRobots),
		task("play_wave", 20, "Finish # waves", mvm)
	),
	job(
		"Tank Buster",
		1,
		"It is slow and it is large. Do not miss.",
		task("damage_tank", 15_000, "Deal # damage to tanks", mvm)
	),
	job(
		"Heavy Metal",
		2,
		"The bigger they are, the longer it takes.",
		task("damage", 40_000, "Deal # damage to giant robots", mvmGiants),
		task("kill", 15, "Destroy # giant robots", mvmGiants)
	),
	job(
		"Bomb Squad",
		1,
		"Whoever carries it has a very short career.",
		task("kill_bomb_carrier", 15, "Destroy # bomb carriers", mvm)
	),
	job(
		"Defuse the Situation",
		2,
		"Not one step closer to the hatch.",
		task("kill_bomb_carrier", 40, "Destroy # bomb carriers", mvm),
		task("play_wave", 8, "Finish # waves", mvm)
	),
	job(
		"Money Matters",
		1,
		"They drop it. You pick it up. Simple business.",
		task("collect_money", 3000, "Collect $# in Mann vs. Machine", mvm)
	),
	job(
		"Payroll",
		2,
		"Count it twice. The robots did not.",
		task("collect_money", 10_000, "Collect $# in Mann vs. Machine", mvm),
		task("kill", 150, "Destroy # robots", mvmRobots)
	),
	job(
		"Overtime Pay",
		2,
		"One more wave, they said.",
		task("play_wave", 15, "Finish # waves", mvm)
	),
	job(
		"Giant Problems",
		1,
		"Aim for the knees. All of it is knees.",
		task("kill", 6, "Destroy # giant robots", mvmGiants)
	),
	job(
		"Back on Your Feet",
		1,
		"Nobody stays down on your shift.",
		task("revive_player", 8, "Revive # teammates", mvm)
	),
	job(
		"Power Lunch",
		1,
		"Drink it fast, regret it later.",
		task("use_powerup", 5, "Use # Power Up Canteens", mvm),
		task("kill", 60, "Destroy # robots", mvmRobots)
	),
	job(
		"Blast Radius",
		2,
		"Stand back. No, further.",
		task("kill", 150, "Destroy # robots as Demoman", {
			map: MVM,
			parameters: as("demoman", ROBOTS),
		}),
		task("kill", 150, "Destroy # robots as Soldier", {
			map: MVM,
			parameters: as("soldier", ROBOTS),
		})
	),
	job(
		"Robot Dentist",
		1,
		"Open wide.",
		task("kill", 60, "Destroy # robots as Heavy", {
			map: MVM,
			parameters: as("heavy", ROBOTS),
		}),
		task("damage", 10_000, "Deal # damage to robots as Heavy", {
			map: MVM,
			parameters: as("heavy", ROBOTS),
		})
	),
	job(
		"Sentry Shift",
		1,
		"Your machine against theirs.",
		task("kill_sentry", 80, "Destroy # robots with your sentry", mvm)
	),
	job(
		"Headless Hardware",
		1,
		"They work better without it.",
		task("kill", 25, "Destroy # robots with a headshot", {
			map: MVM,
			parameters: [HEADSHOT, ROBOTS].join(","),
		})
	),
	job(
		"Pocket Fire",
		1,
		"Metal burns if you ask it nicely.",
		task("kill", 80, "Destroy # robots as Pyro", {
			map: MVM,
			parameters: as("pyro", ROBOTS),
		})
	),
	job(
		"Field Hospital",
		2,
		"The robots never sleep, so neither do you.",
		task("heal", 20_000, "Heal # health in Mann vs. Machine", mvm),
		task("deploy_ubercharge", 5, "Deploy # ÜberCharges", mvm)
	),
];
