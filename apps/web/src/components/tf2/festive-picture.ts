// The picture of a weapon with Festive on (#7076). TF2 has none: it hangs the
// lights on the weapon in the game. tools/tf-assets/festive.py drew them ahead
// of time on every picture that a weapon with lights can have here: its own,
// its gold one and those of its skins.

import festivePictures from "./festive-pictures.json";

const MADE: ReadonlySet<string> = new Set(festivePictures);
const SKIN_PICTURE = /\/skins\/(\d+)\/(\d+)\.webp$/;

/** The name festive.py gives the picture: the last part of the game's own, or
 * the numbers of the skin and the weapon. */
function festiveName(picture: string): string {
	const [, skin, weapon] = SKIN_PICTURE.exec(picture) ?? [];
	return skin
		? `skin-${skin}-${weapon}`
		: picture.slice(picture.lastIndexOf("/") + 1);
}

/** The same picture with festive lights on the weapon; as it is for one that
 * TF2 made no lights for. */
export function festivePicture(picture: string): string {
	const name = festiveName(picture);
	return MADE.has(name) ? `/art/tf2/festive/${name}.webp` : picture;
}
