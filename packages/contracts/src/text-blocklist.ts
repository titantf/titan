/**
 * The shared text blocklist: slurs and obvious abuse refused in player-made
 * text (player contract names and descriptions). One file, so web and server
 * refuse the same words. Zod free and import free.
 *
 * Matching folds case, accents and common look-alike characters (0 for o,
 * 1 for i, 3 for e, 4 and @ for a, 5 and $ for s, 7 for t) and joins letters
 * spaced out one by one ("n i g g e r"). `STEMS` match inside a word (they
 * never occur inside ordinary words), `WORDS` match whole words only (so
 * "therapist" or "Scunthorpe" stay allowed) and `PHRASES` match word runs.
 */

/** Matched inside any word. */
const STEMS = [
	"nigger",
	"nigga",
	"faggot",
	"retard",
	"tranny",
	"hitler",
	"killyourself",
] as const;

/** Matched as whole words only. */
const WORDS = [
	"chink",
	"chinks",
	"coon",
	"coons",
	"cunt",
	"dyke",
	"fag",
	"fags",
	"gook",
	"kike",
	"kikes",
	"kys",
	"nazi",
	"nazis",
	"paki",
	"rape",
	"raped",
	"rapist",
	"slut",
	"spic",
	"spics",
	"wetback",
	"whore",
] as const;

/** Matched as consecutive words. */
const PHRASES = [
	"kill yourself",
	"kill urself",
	"heil hitler",
	"sieg heil",
] as const;

const LOOK_ALIKES: Record<string, string> = {
	"0": "o",
	"1": "i",
	"3": "e",
	"4": "a",
	"5": "s",
	"7": "t",
	"@": "a",
	$: "s",
	"!": "i",
	"|": "i",
};

/** Lower case, accents removed, look-alikes mapped, anything else one space. */
export function foldText(text: string): string {
	return text
		.normalize("NFKD")
		.replace(/[̀-ͯ]/gu, "")
		.toLowerCase()
		.replace(/[0-9@$!|]/gu, (ch) => LOOK_ALIKES[ch] ?? ch)
		.replace(/[^a-z]+/gu, " ")
		.trim();
}

/** Words with runs of single letters joined ("n i g g a" becomes "nigga"). */
function joinSpelledOut(words: string[]): string[] {
	const out: string[] = [];
	let letters = "";
	for (const w of words) {
		if (w.length === 1) {
			letters += w;
			continue;
		}
		if (letters) {
			out.push(letters);
			letters = "";
		}
		out.push(w);
	}
	if (letters) {
		out.push(letters);
	}
	return out;
}

/** The first blocked word or phrase in `text`, or null when it is clean. */
export function findBlockedWord(text: string): string | null {
	const folded = foldText(text);
	if (!folded) {
		return null;
	}
	const words = joinSpelledOut(folded.split(" "));
	for (const w of words) {
		if ((WORDS as readonly string[]).includes(w)) {
			return w;
		}
		const stem = STEMS.find((s) => w.includes(s));
		if (stem) {
			return stem;
		}
	}
	const line = ` ${words.join(" ")} `;
	return PHRASES.find((p) => line.includes(` ${p} `)) ?? null;
}
