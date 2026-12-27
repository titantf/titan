// Item pictures that are only black or only white: on a tile of the same tone
// they cannot be seen, so item-frame.css gives them a soft glow there.

/** The tone of each such picture, by its path under /assets or on the site. */
const TONES = new Map<string, "dark" | "light">([
	["/art/pets/items/black-hugcrab.webp", "dark"],
	["/art/pets/items/crow.webp", "dark"],
	["/art/pets/items/spider.webp", "dark"],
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
