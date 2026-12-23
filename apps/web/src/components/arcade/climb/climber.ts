/**
 * The climber in 3D: a real TF2 class model in his team's colours (and,
 * once he stands, the signed-in player's own equipped cosmetics), held
 * inside the hull layout.ts gives every class (a model that would reach out
 * of it in any clip the Climb plays is drawn smaller), moved the way the
 * placement and the sweep test check: from crate top to crate top along
 * `hopFeet`, and a fall that drops straight down and stops on the map.
 */

import type {
	OwnOutfit,
	PlayMerc,
	PlayMercSpec,
	PlayStage,
} from "@hype/tf-stage";

import { type ClimbClips, climbClips } from "./class-clips";
import type { Vec3 } from "./clearance";
import { hullFit } from "./hull-fit";
import { feetOn, hopFeet } from "./layout";
import { fallRest } from "./placement";
import { climberAt, type Game, hopProgress, type Team } from "./scene";
import type { LiveZone } from "./zones";

/** Metres a second a fall picks up each second. */
const GRAVITY = 9.8;
/** How far a fall drops where no map is under it: the tower drawn under
 * the climber is ten floors, and none of it is in a fall's way. */
const FALL_MAX = 6;

export type ClimberClass = PlayMercSpec["cls"];

export interface Look {
	cls: ClimberClass;
	team: Team;
}

export interface Climber {
	dispose: () => void;
	/** Where his feet are now, in the stage. */
	feet: () => Vec3;
	/** How large his model is drawn now (1 is the game's own size). */
	scale: () => number;
	/** Shows a class in a team's colours; resolves once he stands. */
	setLook: (look: Look) => Promise<void>;
	sync: (g: Game, dt: number, live: LiveZone | null) => void;
}

const sameLook = (a: Look | null, b: Look) =>
	a !== null && a.cls === b.cls && a.team === b.team;

/** The signed-in player's own cosmetics for a look, read from this site.
 * The reader is loaded only once he stands, never with the page. */
async function outfitFor(look: Look): Promise<OwnOutfit | null> {
	const { fetchOwnOutfit } = await import("./own-outfit");
	return fetchOwnOutfit(look);
}

export async function createClimber(
	stage: PlayStage,
	first: Look
): Promise<Climber> {
	let merc: PlayMerc | null = null;
	let look: Look | null = null;
	let wanted: Look | null = null;
	let clip = "";
	let feet: Vec3 = feetOn(0, 0);
	/** Where the fall from the last wrong step stops, keyed by its spot. */
	let rest: { key: string; y: number } | null = null;

	/** Builds him in a look (and an outfit) and holds him inside the hull,
	 * measured with everything he wears on; null once another look is
	 * wanted. */
	async function build(
		next: Look,
		outfit: OwnOutfit | null
	): Promise<PlayMerc | null> {
		// Every clip he plays; his reach is measured over all of them.
		const clips = climbClips(next.cls);
		const made = await stage.merc({
			clip: clips.stand,
			...next,
			...(outfit && { cosmetics: outfit.cosmetics }),
		});
		const reach = await made.measure(Object.values(clips));
		if (wanted !== next) {
			made.dispose();
			return null;
		}
		made.group.scale.setScalar(hullFit(reach));
		return made;
	}

	function show(made: PlayMerc, next: Look) {
		if (merc) {
			made.group.position.copy(merc.group.position);
			made.group.rotation.y = merc.group.rotation.y;
		}
		merc?.dispose();
		merc = made;
		look = next;
		clip = "";
	}

	/** Once he stands in stock, the player's own cosmetics for the class go
	 * on (signed out or with nothing equipped, he stays as he is). */
	async function dress(next: Look) {
		const outfit = await outfitFor(next).catch(() => null);
		if (!outfit || wanted !== next) {
			return;
		}
		const made = await build(next, outfit);
		if (made) {
			show(made, next);
		}
	}

	async function setLook(next: Look) {
		if (sameLook(look, next) && merc) {
			return;
		}
		wanted = next;
		const made = await build(next, null);
		if (!made) {
			return;
		}
		show(made, next);
		dress(next).catch(() => undefined);
	}

	function play(name: string, loop = true) {
		if (merc && clip !== name) {
			clip = name;
			merc.play(name, { loop });
		}
	}

	/** Where a fall from `from` stops: on the map under it, or FALL_MAX
	 * down when no checked map is on show. */
	function restOf(from: Vec3, live: LiveZone | null): number {
		const key = `${from.join(",")}:${live ? `${live.seed}:${live.index}` : "-"}`;
		if (rest?.key !== key) {
			const y = live
				? fallRest(live.grid, live.frame, from)
				: Number.NEGATIVE_INFINITY;
			rest = { key, y: Math.max(y, from[1] - FALL_MAX) };
		}
		return rest.y;
	}

	function syncFeet(g: Game, live: LiveZone | null): Vec3 {
		const from = feetOn(g.from.x, g.from.y);
		const to = feetOn(g.to.x, g.to.y);
		const at = hopFeet(from, to, hopProgress(g));
		if (g.run.death !== "fall" || g.fallT <= 0) {
			return at;
		}
		const drop = 0.5 * GRAVITY * g.fallT * g.fallT;
		return [at[0], Math.max(restOf(to, live), at[1] - drop), at[2]];
	}

	function syncClip(g: Game, clips: ClimbClips) {
		const { run } = g;
		const k = hopProgress(g);
		if (run.death === "fall" && g.fallT > 0) {
			play(clips.fall);
		} else if (run.death === "time") {
			play(clips.slump);
		} else if (k < 1) {
			play(clips.hop);
		} else if (climberAt(g).landed < 0.18 && run.started) {
			play(clips.land, false);
		} else {
			play(clips.stand);
		}
	}

	/** How much of his shadow shows: none while he is up in a hop or a
	 * fall, all of it once he stands or lies on something. */
	function syncShadow(g: Game, live: LiveZone | null): number {
		if (g.run.death === "fall" && g.fallT > 0) {
			const down = feet[1] <= restOf(feetOn(g.to.x, g.to.y), live);
			return down ? 1 : 0;
		}
		return 1 - Math.sin(Math.PI * hopProgress(g));
	}

	function sync(g: Game, dt: number, live: LiveZone | null) {
		feet = syncFeet(g, live);
		if (!(merc && look)) {
			return;
		}
		syncClip(g, climbClips(look.cls));
		merc.group.position.set(feet[0], feet[1], feet[2]);
		merc.shade(syncShadow(g, live));
		const turn = g.phase === "ready" ? 0.35 : g.run.facing * Math.PI * 0.36;
		merc.group.rotation.y +=
			(turn - merc.group.rotation.y) * Math.min(1, dt * 14);
	}

	await setLook(first);
	return {
		dispose() {
			wanted = null;
			merc?.dispose();
			merc = null;
		},
		feet: () => feet,
		scale: () => merc?.group.scale.x ?? 0,
		setLook,
		sync,
	};
}
