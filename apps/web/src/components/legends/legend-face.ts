/**
 * The seven by name, in lower case, and their picture's file. Not read from
 * legends-seven-data.ts: a profile would load all it says about them. The test
 * holds the two together.
 */
const FACES: Readonly<Record<string, string>> = {
	dude: "dude",
	eightsheer: "eightsheer",
	fk456: "fk456",
	jun: "jun",
	lecubon: "lecubon",
	leeroy: "leeroy",
	"poot man": "poot-man",
};

/**
 * The small picture of a Legend's face, cut from their poster, or null for a
 * name that is not one of the seven.
 */
export function legendFace(name: string): string | null {
	const wanted = name.trim().toLowerCase();
	const file = Object.hasOwn(FACES, wanted) ? FACES[wanted] : null;
	return file ? `/legends/seven/face/${file}.webp` : null;
}
