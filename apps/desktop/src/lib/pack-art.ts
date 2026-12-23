// Pictures bundled in public/ as small webp, so the Downloads page shows
// them offline: a 16:9 cover, a logo and a few screenshots per pack and per
// extra. Where each one comes from: public/packs/CREDITS.txt. A pack with no
// real art keeps its icon (PackIcon); nothing is drawn in its place.

export interface Art {
	cover: string;
	/** Shown whole on the team colour (a spray), not cropped to fill. */
	fit?: boolean;
	logo: string;
	shots: string[];
}

/** Packs with art in public/packs/<key>/, and how many shots each has. */
export const PACK_SHOTS: Record<string, number> = {
	core: 4,
	"maps-arena": 3,
	"maps-cp": 4,
	"maps-ctf": 2,
	"maps-koth": 3,
	"maps-ma": 2,
	"maps-mvm": 3,
	"maps-payload": 3,
	"maps-slender": 0,
	"maps-titan": 3,
	"maps-winter": 4,
	"mode-deathrun": 3,
	"mode-dodgeball": 3,
	"mode-ff2": 0,
	"mode-jump": 3,
	"mode-mvm": 3,
	"mode-prophunt": 0,
	"mode-sf2": 0,
	"mode-surf": 3,
	"mode-szf": 2,
	"mode-vsh": 3,
	"mode-zombie": 2,
};

export const artIn = (
	dir: string,
	shots: number,
	logo = `${dir}/logo.webp`
): Art => ({
	cover: `${dir}/cover.webp`,
	logo,
	shots: Array.from({ length: shots }, (_, i) => `${dir}/shots/${i + 1}.webp`),
});

/** The pack's pictures, or null when it has no real art. */
export function packArt(key: string): Art | null {
	const shots = PACK_SHOTS[key];
	return shots === undefined ? null : artIn(`/packs/${key}`, shots);
}

/** Every picture the pack's page shows: the cover and the screenshots. */
export const pictureCount = (art: Art | null) =>
	art && art.shots.length > 0 ? art.shots.length + 1 : 0;
