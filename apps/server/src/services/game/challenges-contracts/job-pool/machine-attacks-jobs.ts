// Job pool: Machine Attacks jobs (#853, #1482), Titan's own MvM story on the
// mvm_ma_ep* maps. The board always holds a few of them, picked at random
// (services/progression/contract-rotation.ts), and never one for an episode
// that is out of play (services/servers/map-pools/episodes.ts).
//
// Goals are what anyone playing the episode does anyway: robots, damage,
// support and waves. The hard challenges of titan-mvm-challenges are never a
// job's goal.
import {
	as,
	GIANTS,
	HEADSHOT,
	type JobClass,
	type JobSeed,
	job,
	MACHINE_ATTACKS,
	ROBOTS,
	task,
} from "./seed-kit";

const episodes = { map: MACHINE_ATTACKS };
const episodeRobots = { map: MACHINE_ATTACKS, parameters: ROBOTS };
const episodeGiants = { map: MACHINE_ATTACKS, parameters: GIANTS };
const robotsAs = (cls: JobClass) => ({
	map: MACHINE_ATTACKS,
	parameters: as(cls, ROBOTS),
});

/** Any version of one episode's map: `ep("12b1")` is mvm_ma_ep12b1_*. */
const ep = (n: string, parameters?: string) => ({
	map: `mvm_ma_ep${n}_*`,
	...(parameters ? { parameters } : {}),
});

/** The first ones (#853). */
const FIRST_JOBS: readonly JobSeed[] = [
	job(
		"First Responder",
		1,
		"The alarm is ringing in Machine Attacks. Answer it.",
		task("kill", 100, "Destroy # robots in Machine Attacks", episodeRobots)
	),
	job(
		"Episode Guide",
		2,
		"Start one, see how it ends.",
		task("play_wave", 8, "Finish # waves in Machine Attacks", episodes),
		task("kill", 200, "Destroy # robots in Machine Attacks", episodeRobots)
	),
	job(
		"Season Finale",
		3,
		"Every loose end, tied up with explosives.",
		task("play_wave", 25, "Finish # waves in Machine Attacks", episodes),
		task("kill", 800, "Destroy # robots in Machine Attacks", episodeRobots)
	),
	job(
		"Big Iron",
		2,
		"Some of them need more than one of you.",
		task(
			"damage",
			60_000,
			"Deal # damage to giants in Machine Attacks",
			episodeGiants
		)
	),
	job(
		"Front Line",
		1,
		"Hold the door while the others reload.",
		task(
			"damage",
			20_000,
			"Deal # damage to robots in Machine Attacks",
			episodeRobots
		)
	),
	job(
		"No One Left Behind",
		1,
		"Count heads before you count kills.",
		task("revive_player", 5, "Revive # teammates in Machine Attacks", episodes),
		task("assist", 20, "Get # assists in Machine Attacks", episodes)
	),
];

/** On any episode. */
const ANY_EPISODE_JOBS: readonly JobSeed[] = [
	job(
		"Extra Credit",
		2,
		"Nobody asked for more. You brought more.",
		task("kill", 300, "Destroy # robots in Machine Attacks", episodeRobots),
		task("assist", 30, "Get # assists in Machine Attacks", episodes)
	),
	job(
		"Deleted Scenes",
		3,
		"The parts where everybody reloads.",
		task("kill", 500, "Destroy # robots in Machine Attacks", episodeRobots),
		task("play_wave", 15, "Finish # waves in Machine Attacks", episodes)
	),
	job(
		"Director's Cut",
		3,
		"Longer, louder and with more explosions.",
		task(
			"damage",
			100_000,
			"Deal # damage to robots in Machine Attacks",
			episodeRobots
		)
	),
	job(
		"Stunt Double",
		1,
		"Do it faster and do not look at the camera.",
		task(
			"kill",
			60,
			"Destroy # robots as Scout in Machine Attacks",
			robotsAs("scout")
		)
	),
	job(
		"Special Effects",
		1,
		"Real explosions are cheaper.",
		task(
			"kill",
			100,
			"Destroy # robots as Soldier in Machine Attacks",
			robotsAs("soldier")
		)
	),
	job(
		"Pilot Light",
		1,
		"Every story needs a spark.",
		task(
			"kill",
			80,
			"Destroy # robots as Pyro in Machine Attacks",
			robotsAs("pyro")
		)
	),
	job(
		"Sound Stage",
		2,
		"It was a very quiet set until you arrived.",
		task(
			"kill",
			200,
			"Destroy # robots as Demoman in Machine Attacks",
			robotsAs("demoman")
		)
	),
	job(
		"Lead Role",
		2,
		"Stand in the middle. Take up the whole frame.",
		task(
			"damage",
			40_000,
			"Deal # damage to robots as Heavy in Machine Attacks",
			robotsAs("heavy")
		)
	),
	job(
		"Set Builder",
		1,
		"Your best work shoots back.",
		task(
			"kill_sentry",
			60,
			"Destroy # robots with your sentry in Machine Attacks",
			episodes
		)
	),
	job(
		"Script Doctor",
		2,
		"Nobody gets written out today.",
		task("heal", 15_000, "Heal # health in Machine Attacks", episodes),
		task(
			"deploy_ubercharge",
			4,
			"Deploy # ÜberCharges in Machine Attacks",
			episodes
		)
	),
	job(
		"Close-Up",
		1,
		"One take. Between the eyes.",
		task("kill", 20, "Destroy # robots with a headshot in Machine Attacks", {
			map: MACHINE_ATTACKS,
			parameters: [HEADSHOT, ROBOTS].join(","),
		})
	),
	job(
		"Plot Twist",
		1,
		"They never see the ending coming.",
		task(
			"kill",
			40,
			"Destroy # robots as Spy in Machine Attacks",
			robotsAs("spy")
		)
	),
	job(
		"Supporting Cast",
		1,
		"Somebody has to set up the good shots.",
		task("assist", 40, "Get # assists in Machine Attacks", episodes)
	),
	job(
		"Binge Watch",
		2,
		"Just one more episode.",
		task("play_wave", 12, "Finish # waves in Machine Attacks", episodes)
	),
];

/** On one episode; out of the draw while that episode is out of play. */
const ONE_EPISODE_JOBS: readonly JobSeed[] = [
	job(
		"Cold Open",
		1,
		"This is where it started.",
		task("kill", 80, "Destroy # robots in Episode 1", ep("1", ROBOTS)),
		task("assist", 10, "Get # assists in Episode 1", ep("1"))
	),
	job(
		"Laser Focus",
		1,
		"The gate has lasers. You have aim.",
		task(
			"damage",
			10_000,
			"Deal # damage to robots in Episode 2",
			ep("2", ROBOTS)
		)
	),
	job(
		"Run for It",
		1,
		"The tank does not brake for anyone.",
		task("kill", 60, "Destroy # robots in Episode 2", ep("2", ROBOTS)),
		task("assist", 10, "Get # assists in Episode 2", ep("2"))
	),
	job(
		"Tall Order",
		1,
		"They are bigger than you. Bring friends.",
		task("kill", 60, "Destroy # robots in Episode 3", ep("3", ROBOTS)),
		task("assist", 10, "Get # assists in Episode 3", ep("3"))
	),
	job(
		"Grim Business",
		1,
		"He came to collect. Send him back empty-handed.",
		task("kill", 60, "Destroy # robots in Episode 4", ep("4", ROBOTS))
	),
	job(
		"Under Control",
		2,
		"It only looks like chaos from the outside.",
		task(
			"damage",
			15_000,
			"Deal # damage to robots in Episode 4",
			ep("4", ROBOTS)
		),
		task("revive_player", 2, "Revive # teammates in Episode 4", ep("4"))
	),
	job(
		"Three Strikes",
		2,
		"Come back until they stop getting up.",
		task("play_wave", 3, "Finish # waves in Episode 4", ep("4"))
	),
	job(
		"Deep End",
		2,
		"There is something down there. Several somethings.",
		task("kill", 150, "Destroy # robots in Episode 5", ep("5", ROBOTS))
	),
	job(
		"Exit Strategy",
		1,
		"Everybody leaves. Some of you walk.",
		task("kill", 40, "Destroy # robots in Episode 6", ep("6", ROBOTS)),
		task("revive_player", 2, "Revive # teammates in Episode 6", ep("6"))
	),
	job(
		"Guilty as Charged",
		1,
		"The trial is short. The sentence is shorter.",
		task("kill", 80, "Destroy # robots in Episode 7", ep("7", ROBOTS))
	),
	job(
		"High Tide",
		2,
		"They come in waves. That is the whole plan.",
		task("play_wave", 6, "Finish # waves in Episode 8", ep("8")),
		task("kill", 120, "Destroy # robots in Episode 8", ep("8", ROBOTS))
	),
	job(
		"Out of Warranty",
		1,
		"The upgrade voided it.",
		task(
			"damage",
			15_000,
			"Deal # damage to robots in Episode 8",
			ep("8", ROBOTS)
		)
	),
	job(
		"Shore Leave",
		1,
		"The ships are full. Empty them.",
		task("kill", 80, "Destroy # robots in Episode 9", ep("9", ROBOTS)),
		task("assist", 10, "Get # assists in Episode 9", ep("9"))
	),
	job(
		"Dead Ahead",
		1,
		"Keep walking. It gets worse.",
		task("kill", 60, "Destroy # robots in Episode 10", ep("10", ROBOTS))
	),
	job(
		"Heat Wave",
		1,
		"Dress light. Aim true.",
		task("kill", 80, "Destroy # robots in Episode 10B", ep("10b", ROBOTS))
	),
	job(
		"Return Trip",
		1,
		"You said you would never come back here.",
		task("kill", 80, "Destroy # robots in Episode 11", ep("11", ROBOTS))
	),
	job(
		"Rebel Without a Pause",
		1,
		"It has more health than excuses.",
		task(
			"damage",
			10_000,
			"Deal # damage to robots in Episode 12",
			ep("12", ROBOTS)
		)
	),
	job(
		"Fender Bender",
		1,
		"No insurance company will touch you.",
		task("play_wave", 1, "Finish # wave in Episode 12B1", ep("12b1")),
		task("play_wave", 1, "Finish # wave in Episode 12B2", ep("12b2")),
		task("play_wave", 1, "Finish # wave in Episode 12B3", ep("12b3"))
	),
	job(
		"Dust Off",
		1,
		"The sand gets everywhere. So do they.",
		task("kill", 100, "Destroy # robots in Episode 13", ep("13", ROBOTS))
	),
	job(
		"City Ordinance",
		2,
		"No robots within city limits.",
		task("kill", 150, "Destroy # robots in Episode 14", ep("14", ROBOTS)),
		task(
			"damage",
			15_000,
			"Deal # damage to giants in Episode 14",
			ep("14", GIANTS)
		)
	),
	job(
		"Rush Hour",
		1,
		"The convoy is running late. Keep it that way.",
		task("kill", 100, "Destroy # robots in Episode 15", ep("15", ROBOTS))
	),
	job(
		"Main Event",
		2,
		"Everything led to this. Try to enjoy it.",
		task("kill", 120, "Destroy # robots in Episode 16", ep("16", ROBOTS)),
		task("revive_player", 3, "Revive # teammates in Episode 16", ep("16"))
	),
	job(
		"Gray Area",
		2,
		"The arena is his. The scoreboard is yours.",
		task("kill", 120, "Destroy # robots in Episode 16B", ep("16b", ROBOTS)),
		task(
			"damage",
			20_000,
			"Deal # damage to giants in Episode 16B",
			ep("16b", GIANTS)
		)
	),
];

/** The jobs #1482 added; ./seed.ts writes them once to a pool that lacks them. */
export const NEW_MACHINE_ATTACKS_JOBS: readonly JobSeed[] = [
	...ANY_EPISODE_JOBS,
	...ONE_EPISODE_JOBS,
];

export const MACHINE_ATTACKS_JOBS: readonly JobSeed[] = [
	...FIRST_JOBS,
	...NEW_MACHINE_ATTACKS_JOBS,
];
