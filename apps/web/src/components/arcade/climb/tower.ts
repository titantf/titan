/**
 * The Climb's tower in 3D: 2Fort's mining crates, a crate a floor where
 * layout.ts puts it, MvM cash and TF2's small medkit on the floors that
 * hold them, and a control point on every tenth floor. Only the floors
 * near the climber are built; each zone's tower starts on its map's ground,
 * so the floors under the zone on show are not drawn in it.
 */

import type { Course } from "@hype/contracts/climb-engine";
import type { PlayStage } from "@hype/tf-stage";
import { CRATE_H, cratePick, spot } from "./layout";
import { CLIMB_CRATES, CLIMB_PICKUPS } from "./models";
import { FLOORS_AHEAD } from "./placement";
import type { Game } from "./scene";

/** Floors kept under the climber. */
const BELOW = 10;

type Template = Awaited<ReturnType<PlayStage["prop"]>>;
type Object3D = Template["object"];

interface FloorBits {
	crate: Object3D;
	extra: Object3D | null;
	pickup: Object3D | null;
}

export interface Tower {
	dispose: () => void;
	/** Builds and moves the floors for a frame; `lowest` is the first
	 * floor of the zone on show. */
	sync: (g: Game, lowest: number, clock: number) => void;
}

export async function createTower(stage: PlayStage): Promise<Tower> {
	const { THREE, scene } = stage;
	const [crateA, crateB, coin, medkit, point] = await Promise.all([
		...CLIMB_CRATES.map((model) => stage.prop(model)),
		stage.prop(CLIMB_PICKUPS.coin),
		stage.prop(CLIMB_PICKUPS.medkit),
		stage.prop(CLIMB_PICKUPS.point),
	]);
	const crates: Template[] = [crateA, crateB];
	// Each crate is scaled to one floor's height (layout.ts has the sizes).
	// They are only ever turned end to end, never a quarter turn.
	const scaleOf = (template: Template) => CRATE_H / template.size.y;
	const crateW = Math.max(
		...crates.map((template) => template.size.x * scaleOf(template))
	);

	const group = new THREE.Group();
	group.name = "climb:tower";
	scene.add(group);
	const floors = new Map<number, FloorBits>();
	let course: Course | null = null;

	function fit(template: Template, width: number) {
		const object = template.object.clone(true);
		object.scale.setScalar(width / Math.max(template.size.x, template.size.z));
		return object;
	}

	function buildFloor(g: Game, floor: number): FloorBits {
		const at = g.course.at(floor);
		const template = crates[cratePick(at.x, floor)] as Template;
		const crate = template.object.clone(true);
		crate.scale.setScalar(scaleOf(template));
		crate.rotation.y = (Math.abs(floor) % 2) * Math.PI;
		const base = new THREE.Vector3(...spot(at.x, floor));
		crate.position.copy(base);
		group.add(crate);
		let extra: Object3D | null = null;
		if (floor > 0 && floor % 10 === 0) {
			extra = fit(point, crateW * 0.92);
			extra.position.copy(base).add(new THREE.Vector3(0, CRATE_H, 0));
			group.add(extra);
		}
		let pickup: Object3D | null = null;
		if (at.pickup) {
			pickup = fit(
				at.pickup === "coin" ? coin : medkit,
				crateW * (at.pickup === "coin" ? 0.42 : 0.5)
			);
			pickup.position.copy(base).add(new THREE.Vector3(0, CRATE_H + 0.12, 0));
			pickup.userData.base = pickup.position.y;
			pickup.userData.scale = pickup.scale.x;
			group.add(pickup);
		}
		return { crate, extra, pickup };
	}

	function dropFloor(bits: FloorBits) {
		bits.crate.removeFromParent();
		bits.extra?.removeFromParent();
		bits.pickup?.removeFromParent();
	}

	function clear() {
		for (const bits of floors.values()) {
			dropFloor(bits);
		}
		floors.clear();
	}

	/** Pickups bob and turn; a taken one flies up and shrinks away. */
	function animatePickup(
		g: Game,
		floor: number,
		pickup: Object3D,
		clock: number
	) {
		const flourish = g.taken.find((entry) => entry.floor === floor);
		const age = flourish?.age ?? 0;
		pickup.visible =
			!g.run.taken.has(floor) || (flourish !== undefined && age < 0.45);
		const lift = flourish ? age * 2.4 : Math.sin(clock * 3 + floor) * 0.05;
		pickup.position.y = (pickup.userData.base as number) + lift;
		pickup.rotation.y = clock * (flourish ? 9 : 1.6) + floor;
		const shrink = flourish ? Math.max(0.01, 1 - age * 2) : 1;
		pickup.scale.setScalar((pickup.userData.scale as number) * shrink);
	}

	function sync(g: Game, lowest: number, clock: number) {
		const { course: current } = g;
		if (course !== current) {
			clear();
			course = current;
		}
		const now = g.run.floor;
		const from = Math.max(0, lowest, now - BELOW);
		const to = now + FLOORS_AHEAD;
		for (const [floor, bits] of floors) {
			if (floor < from || floor > to) {
				dropFloor(bits);
				floors.delete(floor);
			}
		}
		for (let floor = from; floor <= to; floor += 1) {
			if (!floors.has(floor)) {
				floors.set(floor, buildFloor(g, floor));
			}
		}
		for (const [floor, { pickup }] of floors) {
			if (pickup) {
				animatePickup(g, floor, pickup, clock);
			}
		}
	}

	return {
		dispose() {
			clear();
			group.removeFromParent();
		},
		sync,
	};
}
