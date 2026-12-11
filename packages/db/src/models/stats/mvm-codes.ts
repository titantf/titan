// Codes the MvM plugin stores in tinyint columns of both datasets.

/** TF2 classes as stored by the MvM plugin (`class` tinyint 1-9). */
export const MVM_CLASSES = [
	"",
	"Scout",
	"Soldier",
	"Pyro",
	"Demoman",
	"Heavy",
	"Engineer",
	"Medic",
	"Sniper",
	"Spy",
] as const;

/** Mission difficulty (`difficulty` tinyint 1-5). */
export const MVM_DIFFICULTIES = [
	"",
	"Normal",
	"Intermediate",
	"Advanced",
	"Expert",
	"Nightmare",
] as const;
