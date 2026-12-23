// Death ragdolls as inventory items (#1485): how a dead body looks in game
// (burning, a gold statue, thrown high). One item fits two loadout slots: the
// owner's own body when they die, and the bodies of the players they kill. The
// dead player's own choice wins; the killer's shows only when the dead player
// has none. A Death Ragdoll is a normal item of type "Death Ragdoll" named
// "Death Ragdoll: <look>"; its `function` is one of DEATH_RAGDOLL_LOOKS, which
// titan-cosmetics/ragdolls.sp reads at the death.
//
// Pure data and functions: web, native and the server import this file.

/** The stored item type of a death ragdoll. */
export const DEATH_RAGDOLL_ITEM_TYPE = "Death Ragdoll";

/** Item names of death ragdolls start with this. */
export const DEATH_RAGDOLL_NAME_PREFIX = "Death Ragdoll: ";

/** The slot of the owner's own body (next free id after upgrade music, 81). */
export const DEATH_RAGDOLL_SLOT_ID = 82;
/** The slot of the bodies of the players the owner kills. */
export const KILL_RAGDOLL_SLOT_ID = 83;

/** The slots' keys in the game's loadout (game-contract LOADOUT_SLOTS). */
export const DEATH_RAGDOLL_SLOT_KEY = "ragdoll";
export const KILL_RAGDOLL_SLOT_KEY = "killragdoll";

/** The slots' names, on the site and in game. */
export const DEATH_RAGDOLL_SLOT_LABEL = "Death Ragdoll (you)";
export const KILL_RAGDOLL_SLOT_LABEL = "Death Ragdoll (kills)";

/** Every look: the item's `function` and its name. "Random" picks one of the others per death. */
export const DEATH_RAGDOLL_LOOKS = {
	Ash: "Ash",
	Burning: "Burning",
	Decapitated: "Head Decapitation",
	Dissolve: "Cow Mangler Dissolve",
	Electrocuted: "Electrocuted",
	Gibs: "Blown Apart",
	Gold: "Gold",
	Ice: "Ice",
	Launch: "High Velocity",
	Random: "Random",
	Shatter: "Fall Apart",
} as const;

export type DeathRagdollLook = keyof typeof DEATH_RAGDOLL_LOOKS;

/** The functions the Item Editor accepts for a death ragdoll. */
export const DEATH_RAGDOLL_FUNCTION_FORMAT = new RegExp(
	`^(?:${Object.keys(DEATH_RAGDOLL_LOOKS).join("|")})$`
);

/** Whether an item type is the death ragdoll type (a "Limited" one too). */
export const isDeathRagdollItemType = (
	type: string | null | undefined
): boolean => (type ?? "").includes(DEATH_RAGDOLL_ITEM_TYPE);
