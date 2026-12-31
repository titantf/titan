// The "Be the X" items (#1229): the user turns into a boss until they die or
// the round ends. One per boss and per Legend that has an egg and whose model
// works on a player: Monoculus (a flying eye) and the Skeleton Horde (a group)
// have none. A boss is neutral (#1904): both teams fight it. Price and rarity are those of the matching egg. The game server
// applies them after the API confirms the use (titan-consumables
// playerboss.sp), so an undelivered one is refunded. They go on sale with the
// rest of RELEASED_ITEMS (released-items.ts).
import type { ReleasedItemDef } from "./released-items";

export const PLAYER_BOSS_FIRST_ID = 4980;

/** The rules every one of them has. */
const RULES =
	"Both teams can fight you, and you fight both teams' players and buildings: you are on nobody's side, cannot capture anything, and hurt nobody in a spawn room. Everyone sees your health as a boss bar. It grows with the number of players, one hit takes at most 150 of it (a backstab more), and nothing heals you. Kills and damage as the boss earn nothing. One player boss per server at a time, then a 5 minute wait. Normal servers only; refused and not spent in boss modes, Class Wars, minigames, MvM and Dodgeball, while dead, on a capture point, or where there is no room.";

const playerBoss = (
	offset: number,
	key: string,
	name: string,
	image: string,
	what: string
): ReleasedItemDef => ({
	description: `${what} ${RULES}`,
	function: `Item_Be${key}`,
	image: `art/items/${image}.webp`,
	legacyId: PLAYER_BOSS_FIRST_ID + offset,
	name,
	price: 666_600,
	quality: "Exotic",
	type: "Consumable",
});

const beLegend = (numeral: string, slot: number): ReleasedItemDef =>
	playerBoss(
		slot + 1,
		`Legend${slot}`,
		`Be Legend ${numeral}`,
		`legend-egg-${slot}`,
		`Turns you into Legend ${numeral} of Defeat the 7 Legends (the Legends page shows who it is) until you die or the round ends: its giant robot body, class, weapons and cosmetics, and a power on your action key (H). Not usable while that Legend cannot fight.`
	);

export const PLAYER_BOSS_ITEMS: ReleasedItemDef[] = [
	playerBoss(
		0,
		"Horsemann",
		"Be the Horsemann",
		"horsemann-egg",
		"Turns you into the Horseless Headless Horsemann until you die or the round ends: his body, voice and heavy steps that shake the ground, and his axe, which reaches far and kills a normal player with one hit. Right click is Boo!: everyone near you runs away for 3 seconds. You see yourself from behind, and your buttons and their waiting times are on your screen."
	),
	playerBoss(
		1,
		"Merasmus",
		"Be the Merasmus",
		"be-merasmus",
		"Turns you into Merasmus until you die or the round ends: his body, voice and animations, and a staff that throws people back. Right click throws a bomb, R is Hellfire, which throws everyone near you up and burns them, middle mouse is a storm of bombs around you, and your action key (H) teleports you to another part of the map. You see yourself from behind, and your buttons and their waiting times are on your screen."
	),
	beLegend("I", 1),
	beLegend("II", 2),
	beLegend("III", 3),
	beLegend("IV", 4),
	beLegend("V", 5),
	beLegend("VI", 6),
	beLegend("VII", 7),
	playerBoss(
		16,
		"SaxtonHale",
		"Be the Saxton Hale",
		"be-saxton-hale",
		"Turns you into Saxton Hale until you die or the round ends: a Heavy in his mask, as fast as a Medic, with only his fists, which hit three times as hard. R is a leap, and whoever stands where you land is blasted away. Your action key (H) is a shockwave around you. Your buttons and their waiting times are on your screen."
	),
];
