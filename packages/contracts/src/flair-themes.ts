// Profile themes (#1616) and their pieces (#1850). A theme item is the page
// itself: its scene, its colours and its moving effect. Every theme also has a
// frame, a backdrop, a nameplate, a banner and a name style in its look. Those
// are items of their own: worn, traded and sold alone, and mixed with the
// pieces of other themes. The shop sells the whole set as a bundle
// (./shop-bundles).
//
// The art is in apps/web/public/themes/<slug>, drawn for titan.tf; the colours
// and the motion are in apps/web/src/flair-themes.css and apps/web/src/themes.
// A new theme starts in COMING_THEMES below, with its art and its colours.
import {
	FLAIR_KIND_LABEL,
	type FlairItem,
	type FlairKind,
	flairItem,
} from "./flair-item";

/** The themes, in the order the shop and the Loadout list them. */
export const THEME_FLAIR: readonly FlairItem[] = [
	flairItem(
		"theme",
		"theme-badlands",
		"Final Delivery",
		"The bomb rolls through the canyon to its last stop. Red rock and a timber trestle under a wide sky.",
		{ quality: "Uncommon" }
	),
	flairItem(
		"theme",
		"theme-blueprint",
		"Drawing Board",
		"The Engineer's own sheet: a Sentry Gun, a Dispenser and a Teleporter in white ink, with a warning about Spies.",
		{ quality: "Uncommon" }
	),
	flairItem(
		"theme",
		"theme-coldfront",
		"Coldfront Lodge",
		"A red log cabin under the mountains. Snow falls all day, and at night the aurora comes out.",
		{ animated: true, quality: "Rare" }
	),
	flairItem(
		"theme",
		"theme-mvm",
		"Mann Up",
		"Gray Mann's robots reach the gate. Searchlights sweep, sparks rise and every eye glows blue.",
		{ animated: true, quality: "Epic" }
	),
	flairItem(
		"theme",
		"theme-halloween",
		"Monoculus Moon",
		"The moon over the haunted manor is looking back at you. Ghosts float, fog drifts and the thorns hold a lantern.",
		{ animated: true, quality: "Epic" }
	),
	flairItem(
		"theme",
		"theme-vault",
		"Australium Vault",
		"A vault door of solid Australium with the ringed planet on its lock. The gold never stops glinting.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-titan",
		"Saturnrise",
		"The view from Titan, the moon this place is named after. A rocket jumper hangs in the haze while Saturn comes up.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-badwater-sundown",
		"Badwater at Sundown",
		"The sun goes down behind the old mining town, and the shadows grow long. Now and then someone still pushes the cart up the hill, and the lights come on behind it.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-egypt-sandstorm",
		"Egypt Sandstorm",
		"A wall of sand waits behind the pyramids. When it comes there is nothing left but two eyes in the dust, and then it gives everything back.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-sawmill",
		"Sawmill in the Rain",
		"Rain you can almost hear, and a crow on the roof that has had enough of it. Now and then the big saw starts, and a log goes through.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-midnight",
		"Midnight Over Upward",
		"The tower clock strikes twelve and the whole valley lights up. Fireworks burst behind the mine, string lights glow and the scene moves with you.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-doomsday",
		"Doomsday Launch",
		"The rocket stands on its pad in the steam and the warning lights turn red. Then the engine lights up the desert and it goes up through the clouds.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-smissmas-eve",
		"Smissmas Eve",
		"The lights come on house by house, up to the star on the tower. Snow falls, a present hops and the present train crosses the trestle.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-skull-island",
		"Skull Island",
		"Green light wakes behind the eyes of Merasmus' island. Bats leave its mouth, and now and then a portal opens between the teeth.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-carrier-down",
		"Carrier Down",
		"Gray Mann's carrier lies burning behind Coal Town. The last lights stutter in its windows, and something inside still blows up.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-space-base",
		"Space Base",
		"A quiet base on a rock without air, until the meteors come down. One hits close, and the lamps stutter back on.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-hydro",
		"Hydro Thunderstorm",
		"Rain over the dam and one lamp in the wind. Then lightning finds the rod, and for a blink you see all of it.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-mannhattan-siege",
		"Mannhattan Siege",
		"Two searchlights look for robots from the roofs of Mannhattan. The one that carries the bomb hopes they look the other way.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-gray-mann-factory",
		"Gray Mann's Factory",
		"Robots roll past the melting pot and get a chest, two arms and a head. Now and then the line stops, and one of them looks at you.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-dovecote-surgery",
		"Medic's Lab",
		"The Medic stands in his surgery among his doves. One flies across now and then, and his medigun heals a wilted flower.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-mann-co-warehouse",
		"Mann Co. Warehouse",
		"Shelves full of crates under old lamps that swing at night. Now and then a lid flies up, and a hat jumps out for a look around.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-eyeaduct",
		"Monoculus over Eyeaduct",
		"The giant eye hangs over the bridge and looks around. When it loses its temper, it shoots an eye of its own across the sky. By day it nods off in the mist.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-helltower",
		"Helltower at Midnight",
		"Two carts climb past the old clock tower. When it strikes twelve, green light breaks the ground and the skeletons climb out.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-engineer-workshop",
		"Engineer's Workshop",
		"A barn full of tools, with the farm behind the open door. Now and then a Sentry Gun wakes up, looks around with its light and folds asleep again.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-deep-sea-lab",
		"Deep Sea Lab",
		"Glass domes glow on the sea floor. Then something huge swims past behind them, and the lamps fail one by one.",
		{ animated: true, quality: "Mythic" }
	),
	flairItem(
		"theme",
		"theme-pyroland",
		"Pyroland",
		"An organ on a candy hill blows bubbles, and a balloon snail drifts by. When it plays, a ribbon in five colours streams over the land.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-casino-night",
		"Casino Night",
		"A warm hall under a neon sign, with rows of bulbs and three slot machines. Now and then all of them stop at sevens and the coins pour out.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-mercenary-park",
		"Mercenary Park",
		"The yeti park, right under a volcano. When it rumbles, the tram cars stop, the gulls take off and lava stones fly.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-dodgeball-court",
		"Dodgeball Court",
		"The launcher fires a rocket that follows you. Two Pyros blow it back and forth, faster each time, until one is too late.",
		{ animated: true, quality: "Legendary" }
	),
	flairItem(
		"theme",
		"theme-spy-rooftop",
		"Spy's Rainy Rooftop",
		"A wet roof over an old town with warm windows. A Spy smokes at a chimney, cloaks away and comes back at another one. Lightning shows that he is not alone.",
		{ animated: true, quality: "Legendary" }
	),
];

/**
 * Themes on the site and not out yet: no list, shop or item has them. Only
 * their own address shows one (`/u/<steamId>?try=<id>`), so that its look is
 * checked on the live site first. A theme waits here with `event: "Not out yet"`
 * and comes out by moving to THEME_FLAIR without it, and its set getting store
 * ids in ./site-items.
 */
export const COMING_THEMES: readonly FlairItem[] = [
	flairItem(
		"theme",
		"theme-lantern-creek",
		"Lantern Creek Camp",
		"A cook keeps a fire high up in the jungle. Two eyes light up in the bushes, a pan clangs, and the fruit thief runs for the trees.",
		{ animated: true, event: "Not out yet", quality: "Legendary" }
	),
];

/** Every theme the site can draw. */
export const DRAWN_THEMES: readonly FlairItem[] = [
	...THEME_FLAIR,
	...COMING_THEMES,
];

/**
 * The kinds a whole profile look has. A shop theme brings the effect and its
 * set has a piece for each other kind; a member's own theme (./theme-look)
 * dresses them all. A hat and a medal stay the player's own.
 */
export const THEME_COVERS = [
	"frame",
	"backdrop",
	"nameplate",
	"effect",
	"banner",
	"nameStyle",
] as const satisfies readonly FlairKind[];
export type ThemeCover = (typeof THEME_COVERS)[number];

export const isThemeCover = (kind: string): kind is ThemeCover =>
	THEME_COVERS.some((cover) => cover === kind);

/**
 * The kinds a theme has a piece for, in the order a set lists them. There is
 * no effect: a theme's effect is the moving part of its own scene.
 */
export const THEME_PIECE_KINDS = [
	"frame",
	"backdrop",
	"nameplate",
	"banner",
	"nameStyle",
] as const satisfies readonly ThemeCover[];
export type ThemePieceKind = (typeof THEME_PIECE_KINDS)[number];

/** Start of a piece's id, as in the rest of the catalogue ("plate-dusk"). */
const PIECE_PREFIX: Record<ThemePieceKind, string> = {
	backdrop: "backdrop",
	banner: "banner",
	frame: "frame",
	nameStyle: "name",
	nameplate: "plate",
};

const PIECE_NAME: Record<ThemePieceKind, string> = {
	backdrop: "Backdrop",
	banner: "Banner",
	frame: "Frame",
	nameStyle: "Name Style",
	nameplate: "Nameplate",
};

const isPieceKind = (kind: FlairKind): kind is ThemePieceKind =>
	THEME_PIECE_KINDS.some((piece) => piece === kind);

/**
 * The piece of a theme's set for `kind`: `theme-titan` has the frame
 * `frame-theme-titan`. Undefined for a kind it has no piece for.
 */
export const themePieceId = (
	themeId: string,
	kind: FlairKind
): string | undefined =>
	isPieceKind(kind) ? `${PIECE_PREFIX[kind]}-${themeId}` : undefined;

/** Every piece of `themes`, theme by theme. Its art never moves by itself. */
const piecesOf = (themes: readonly FlairItem[]): FlairItem[] =>
	themes.flatMap(({ event, id, name, quality }) =>
		THEME_PIECE_KINDS.map((kind) =>
			flairItem(
				kind,
				`${PIECE_PREFIX[kind]}-${id}`,
				`${name} ${PIECE_NAME[kind]}`,
				`The ${FLAIR_KIND_LABEL[kind].toLowerCase()} of the ${name} set. Wear it alone or with pieces of other sets.`,
				{ event, quality }
			)
		)
	);

export const THEME_PIECE_FLAIR: readonly FlairItem[] = piecesOf(THEME_FLAIR);

/** The themes that are not out yet, and their pieces. */
export const COMING_FLAIR: readonly FlairItem[] = [
	...COMING_THEMES,
	...piecesOf(COMING_THEMES),
];

/** The ids of a theme's whole set: the theme, then its pieces. */
export const themeSetIds = (themeId: string): string[] => [
	themeId,
	...THEME_PIECE_KINDS.map((kind) => `${PIECE_PREFIX[kind]}-${themeId}`),
];

/** The theme whose set holds `itemId`: the theme itself or one of its pieces. */
export const themeOfSetItem = (itemId: string): FlairItem | undefined =>
	DRAWN_THEMES.find(({ id }) => themeSetIds(id).includes(itemId));
