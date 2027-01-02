// Item pictures that are only black or only white: on a tile of the same tone
// they cannot be seen, so item-frame.css gives them a soft glow there.

/** The black coins among the badge's skins, and the see-through skins (#6996). */
const DARK_BADGES = [
	8, 9, 10, 11, 14, 15, 16, 17, 20, 21, 22, 23, 26, 27, 28, 29,
];
const SEE_THROUGH = ["monoculus-2", "monoculus-3", "target-duck-1"];

const skins = (names: readonly string[], tone: "dark" | "light") =>
	names.map((name) => [`/art/pets/skins/${name}.webp`, tone] as const);

/** The tone of each such picture, by its path under /assets or on the site. */
const TONES = new Map<string, "dark" | "light">([
	["/art/pets/items/black-hugcrab.webp", "dark"],
	["/art/pets/items/crow.webp", "dark"],
	["/art/pets/items/spider.webp", "dark"],
	...skins(
		DARK_BADGES.map((skin) => `casual-badge-${skin}`),
		"dark"
	),
	...skins(SEE_THROUGH, "light"),
	["images/items/trails/blade.png", "light"],
	["images/items/trails/footprint.png", "light"],
	["images/items/trails/heart.png", "dark"],
	["images/items/trails/jackass.png", "dark"],
	["images/items/trails/playboy.png", "light"],
	["images/items/trails/skull.png", "dark"],
]);

const ASSETS = /^.*\/assets\//;

/** "dark" or "light" for a picture that a tile of that tone hides. */
export const artTone = (src: string): "dark" | "light" | undefined =>
	TONES.get(src.replace(ASSETS, ""));
