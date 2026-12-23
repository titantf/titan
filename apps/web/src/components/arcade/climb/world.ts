/**
 * The Climb in 3D, from the game's own files: the tower of 2Fort's crates
 * (tower.ts), the climber as a real TF2 class (climber.ts), each zone in a
 * real TF2 map with its sky and light, stood where nothing touches it and
 * made ready before the climber gets there (zones.ts), and the camera
 * (camera-rig.ts). `sync` turns a `Game` into a frame.
 */

import { ZONES } from "@hype/contracts/climb-engine";
import type { PlayStage } from "@hype/tf-stage";
import { createCameraRig } from "./camera-rig";
import type { Vec3 } from "./clearance";
import { createClimber, type Look } from "./climber";
import { CRATE_H, feetOn, LEAN_FLOORS, panelAside } from "./layout";
import type { Game } from "./scene";
import { createTower } from "./tower";
import { createZones, type LiveZone } from "./zones";

/** Floors the climber moves before the map's light on him is looked up
 * again. */
const RELIGHT_FLOORS = 3;
/** The camera looks at this far over the climber's feet, in metres. */
const FOCUS_UP = 0.9;

export interface ClimbWorld {
	dispose: () => void;
	resize: (width: number, height: number) => void;
	/** How large the climber's model is drawn (1 is the game's own size). */
	scale: () => number;
	/** Shows the climber as a class in a team's colours; resolves once he
	 * stands (only that class's model is loaded, the last one is let go). */
	setLook: (look: Look) => Promise<void>;
	sync: (g: Game, dt: number) => void;
}

export interface WorldEvents {
	/** Map loading: 0 to 1, then null once it stands. */
	onLoading: (done: number | null) => void;
	/** The map the climber needs did not load (its grid or its model). */
	onMapFailed: (error: unknown) => void;
}

const liveKey = (live: LiveZone | null) =>
	live ? `${live.seed}:${live.index}` : "";

export async function createClimbWorld(
	stage: PlayStage,
	look: Look,
	events: WorldEvents
): Promise<ClimbWorld> {
	const zones = createZones(stage, events.onLoading, events.onMapFailed);
	const [tower, climber] = await Promise.all([
		createTower(stage),
		createClimber(stage, look),
	]);
	const start = feetOn(0, 0);
	const rig = createCameraRig(stage, [start[0], start[1] + FOCUS_UP, start[2]]);
	let clock = 0;
	let litKey = "";
	let litAt = Number.NaN;

	/** The map's light where the climber is now: when the map on show
	 * changes, and every few floors he moves. */
	function syncLight(live: LiveZone | null, feet: Vec3) {
		const key = liveKey(live);
		if (
			key === litKey &&
			Math.abs(feet[1] - litAt) < RELIGHT_FLOORS * CRATE_H
		) {
			return;
		}
		litKey = key;
		[, litAt] = feet;
		stage.relight([feet[0], feet[1], feet[2]], zones.sunReach(feet));
	}

	/** What the camera follows: the climber, but not down a fall. */
	function focusOf(g: Game, feet: Vec3): Vec3 {
		const at = g.run.death === "fall" ? feetOn(g.to.x, g.to.y) : feet;
		return [at[0], at[1] + FOCUS_UP, at[2]];
	}

	/** A panel covers the left of a wide screen until the climb starts. */
	function asideOf(g: Game): number {
		if (g.phase === "playing") {
			return 0;
		}
		const { floor } = g.run;
		const now = g.course.at(floor).x;
		return panelAside(g.course.at(floor + LEAN_FLOORS).x - now);
	}

	return {
		dispose() {
			zones.dispose();
			tower.dispose();
			climber.dispose();
		},
		resize: stage.resize,
		scale: climber.scale,
		setLook: climber.setLook,
		sync(g, dt) {
			clock += dt;
			zones.sync(g);
			const live = zones.live(g);
			const lowest = live ? (ZONES[live.index]?.from ?? 0) : 0;
			tower.sync(g, lowest, clock);
			climber.sync(g, dt, live);
			const feet = climber.feet();
			syncLight(live, feet);
			rig.sync(focusOf(g, feet), live, g.shake, dt, asideOf(g));
			stage.frame(dt);
		},
	};
}
