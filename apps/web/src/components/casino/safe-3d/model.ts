/**
 * The safe, built from shapes in a cartoon take on TF2's painted style: a
 * chunky BLU-steel box on four feet, a mustard-brass door hung on two
 * hinges, a numbered combination dial, a three-spoke handle, three bolts,
 * and inside, RED velvet with stacks of cash and gold bars. Toon shading and
 * outlines come from toon.ts. Units are metres-ish; the floor is FLOOR_Y.
 */

import {
	BoxGeometry,
	CircleGeometry,
	ConeGeometry,
	CylinderGeometry,
	Group,
	IcosahedronGeometry,
	type Material,
	Mesh,
	MeshBasicMaterial,
	type MeshToonMaterial,
	type Object3D,
	PlaneGeometry,
	PointLight,
	SphereGeometry,
	Texture,
	Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { dialFace, plateText, softDot } from "./textures";
import { addOutlines, toon } from "./toon";

const W = 2;
const H = 2.3;
const D = 1.7;
const WALL = 0.16;
/** The door opening. */
const OW = W - WALL * 2;
const OH = H - WALL * 2;
const DOOR_W = OW - 0.04;
const DOOR_H = OH - 0.04;
const DOOR_T = 0.22;
const FRONT = D / 2;
export const FLOOR_Y = -H / 2 - 0.12;
/** The name plate on the door, from the middle of the door. */
const PLATE = { h: 0.16, w: 0.72, x: 0.1, y: 0.8 } as const;
const RIVET = 0.034;

/** Whether a rivet here would poke out through the name plate or crowd its
 * edge. */
function underPlate(x: number, y: number): boolean {
	const room = RIVET + 0.02;
	return (
		Math.abs(x - PLATE.x) < PLATE.w / 2 + room &&
		Math.abs(y - PLATE.y) < PLATE.h / 2 + room
	);
}

export interface SafeModel {
	boltIn: number;
	boltOut: number;
	/** Bolt rods, slid along x by the stage. */
	bolts: Mesh[];
	dial: Group;
	dispose: () => void;
	/** Door pivot on the hinge line; turn it on y. */
	door: Group;
	/** Soft light on the floor, so the shadow shows on a dark card. */
	glow: MeshBasicMaterial;
	handle: Group;
	inner: PointLight;
	ledGreen: MeshToonMaterial;
	ledRed: MeshToonMaterial;
	paint: MeshToonMaterial;
	root: Group;
	shadow: MeshBasicMaterial;
	/** Cartoon smoke puffs; the stage pops them up and shrinks them away. */
	smoke: Mesh[];
}

function disposeMaterial(material: Material): void {
	for (const value of Object.values(material)) {
		if (value instanceof Texture) {
			value.dispose();
		}
	}
	material.dispose();
}

function disposeTree(root: Object3D): void {
	root.traverse((o) => {
		const mesh = o as Mesh;
		mesh.geometry?.dispose();
		const materials = Array.isArray(mesh.material)
			? mesh.material
			: [mesh.material];
		for (const material of materials) {
			if (material) {
				disposeMaterial(material);
			}
		}
	});
}

export function buildSafe(): SafeModel {
	const root = new Group();
	const add = <T extends Object3D>(parent: Object3D, o: T): T => {
		parent.add(o);
		return o;
	};
	const box = (w: number, h: number, d: number, r = 0.06) =>
		new RoundedBoxGeometry(w, h, d, 3, r);

	// TF2's palette: dusty BLU steel, mustard brass, warm darks, RED velvet.
	const paint = toon("#4f6b7b");
	const paintLight = toon("#6a8797");
	const brass = toon("#cf9a3c");
	const steel = toon("#c4bfb2");
	const black = toon("#2e2622");
	const velvet = toon("#a8372f");
	const cash = toon("#8fb86b");
	const band = toon("#f1e4bf");
	const gold = toon("#eaa92e", {
		emissive: "#6a3a00",
		emissiveIntensity: 0.2,
	});
	const ledRed = toon("#5a1512", { emissive: "#ff4a2e" });
	const ledGreen = toon("#123f1c", { emissive: "#53ff86" });

	// Body: five walls and a raised brass-edged frame round the opening.
	const body = add(root, new Group());
	const wall = (
		w: number,
		h: number,
		d: number,
		x: number,
		y: number,
		z: number
	) => {
		const m = add(body, new Mesh(box(w, h, d), paint));
		m.position.set(x, y, z);
	};
	wall(W, H, WALL, 0, 0, -D / 2 + WALL / 2);
	wall(WALL, H, D, -W / 2 + WALL / 2, 0, 0);
	wall(WALL, H, D, W / 2 - WALL / 2, 0, 0);
	wall(W, WALL, D, 0, H / 2 - WALL / 2, 0);
	wall(W, WALL, D, 0, -H / 2 + WALL / 2, 0);
	const rim = (w: number, h: number, x: number, y: number) => {
		const m = add(body, new Mesh(box(w, h, 0.09, 0.035), brass));
		m.position.set(x, y, FRONT + 0.02);
	};
	rim(W - 0.06, 0.07, 0, OH / 2 + 0.035);
	rim(W - 0.06, 0.07, 0, -OH / 2 - 0.035);
	rim(0.07, OH + 0.14, -OW / 2 - 0.035, 0);
	rim(0.07, OH + 0.14, OW / 2 + 0.035, 0);
	for (const [x, z] of [
		[-1, -1],
		[1, -1],
		[-1, 1],
		[1, 1],
	] as const) {
		const foot = add(body, new Mesh(box(0.34, 0.16, 0.34, 0.07), black));
		foot.position.set(x * (W / 2 - 0.22), -H / 2 - 0.05, z * (D / 2 - 0.22));
	}

	// Inside: velvet lining, a shelf of gold, cash on the floor, a warm light.
	const inside = add(body, new Group());
	const line = (
		w: number,
		h: number,
		d: number,
		x: number,
		y: number,
		z: number
	) => {
		const m = add(inside, new Mesh(new BoxGeometry(w, h, d), velvet));
		m.userData.noOutline = true;
		m.position.set(x, y, z);
	};
	const backZ = -D / 2 + WALL;
	line(OW, OH, 0.02, 0, 0, backZ + 0.01);
	line(0.02, OH, D - WALL, -OW / 2 + 0.01, 0, WALL / 2 - 0.02);
	line(0.02, OH, D - WALL, OW / 2 - 0.01, 0, WALL / 2 - 0.02);
	line(OW, 0.02, D - WALL, 0, OH / 2 - 0.01, WALL / 2 - 0.02);
	line(OW, 0.02, D - WALL, 0, -OH / 2 + 0.01, WALL / 2 - 0.02);
	const shelf = add(
		inside,
		new Mesh(box(OW - 0.04, 0.06, D - 0.6, 0.02), paintLight)
	);
	shelf.position.set(0, 0.05, -0.15);
	const barGeo = box(0.34, 0.11, 0.16, 0.025);
	for (const [x, y] of [
		[-0.36, 0],
		[0, 0],
		[0.36, 0],
		[-0.18, 1],
		[0.18, 1],
		[0, 2],
	] as const) {
		const bar = add(inside, new Mesh(barGeo, gold));
		bar.position.set(x, 0.135 + y * 0.11, -0.1);
		bar.rotation.y = (x * 7) % 0.12;
	}
	const stackGeo = box(0.42, 0.13, 0.24, 0.015);
	const bandGeo = new BoxGeometry(0.08, 0.135, 0.245);
	for (const [x, y, z] of [
		[-0.42, 0, 0.05],
		[-0.42, 1, 0.05],
		[0.05, 0, -0.1],
		[0.05, 1, -0.1],
		[0.05, 2, -0.1],
		[0.45, 0, 0.15],
		[-0.2, 0, -0.45],
	] as const) {
		const stack = add(inside, new Mesh(stackGeo, cash));
		stack.position.set(x, -OH / 2 + 0.085 + y * 0.135, z);
		stack.rotation.y = ((x + y) * 3) % 0.3;
		add(stack, new Mesh(bandGeo, band));
	}
	const inner = add(inside, new PointLight("#ffd27a", 0, 3.2, 1.6));
	inner.position.set(0, 0.6, 0.3);

	// Hinges on the left of the frame.
	const hingeGeo = new CylinderGeometry(0.075, 0.075, 0.36, 20);
	for (const y of [-0.62, 0.62]) {
		const hinge = add(body, new Mesh(hingeGeo, brass));
		hinge.position.set(-OW / 2 - 0.02, y, FRONT + 0.06);
	}

	// Door, turning on its front left corner (the hinge line). `face` is its centre.
	const door = add(root, new Group());
	door.position.set(-OW / 2 + 0.01, 0, FRONT + 0.06);
	const face = add(door, new Group());
	face.position.set(DOOR_W / 2, 0, -DOOR_T / 2);
	add(face, new Mesh(box(DOOR_W, DOOR_H, DOOR_T, 0.09), paint));
	const panel = add(
		face,
		new Mesh(box(DOOR_W - 0.3, DOOR_H - 0.3, 0.05, 0.04), paintLight)
	);
	panel.position.z = DOOR_T / 2 + 0.01;
	const zf = DOOR_T / 2 + 0.035;
	const rivetGeo = new SphereGeometry(RIVET, 12, 8);
	const rx = (DOOR_W - 0.42) / 2;
	const ry = (DOOR_H - 0.42) / 2;
	for (let i = 0; i < 5; i += 1) {
		const t = i / 4;
		for (const [x, y] of [
			[-rx + t * 2 * rx, ry],
			[-rx + t * 2 * rx, -ry],
			[-rx, -ry + t * 2 * ry],
			[rx, -ry + t * 2 * ry],
		]) {
			if (underPlate(x, y)) {
				continue;
			}
			const rivet = add(face, new Mesh(rivetGeo, brass));
			rivet.position.set(x, y, zf);
		}
	}
	const plate = add(face, new Mesh(box(PLATE.w, PLATE.h, 0.025, 0.02), brass));
	plate.position.set(PLATE.x, PLATE.y, zf);
	const label = add(
		face,
		new Mesh(
			new PlaneGeometry(0.68, 0.13),
			toon("#ffffff", { map: plateText() })
		)
	);
	label.userData.noOutline = true;
	label.position.set(PLATE.x, PLATE.y, zf + 0.014);

	// Combination dial: numbered face, brass rim, knurled grip, fixed marker.
	const dial = add(face, new Group());
	dial.position.set(0.1, 0.25, zf);
	const rimMesh = add(
		dial,
		new Mesh(new CylinderGeometry(0.33, 0.35, 0.09, 48), brass)
	);
	rimMesh.rotation.x = Math.PI / 2;
	rimMesh.position.z = 0.045;
	const dialFaceMesh = add(
		dial,
		new Mesh(new CircleGeometry(0.3, 64), toon("#ffffff", { map: dialFace() }))
	);
	dialFaceMesh.userData.noOutline = true;
	dialFaceMesh.position.z = 0.091;
	const grip = add(
		dial,
		new Mesh(new CylinderGeometry(0.11, 0.13, 0.14, 24), brass)
	);
	grip.rotation.x = Math.PI / 2;
	grip.position.z = 0.15;
	const marker = add(face, new Mesh(new ConeGeometry(0.05, 0.1, 3), brass));
	marker.rotation.z = Math.PI;
	marker.position.set(0.1, 0.25 + 0.41, zf + 0.02);

	// Lights to the right of the dial.
	const ledGeo = new SphereGeometry(0.045, 16, 12);
	const red = add(face, new Mesh(ledGeo, ledRed));
	red.position.set(0.6, 0.38, zf);
	const green = add(face, new Mesh(ledGeo, ledGreen));
	green.position.set(0.6, 0.14, zf);

	// Three-spoke handle.
	const handle = add(face, new Group());
	handle.position.set(0.1, -0.42, zf);
	const hub = add(
		handle,
		new Mesh(new CylinderGeometry(0.1, 0.12, 0.14, 24), steel)
	);
	hub.rotation.x = Math.PI / 2;
	hub.position.z = 0.06;
	const spokeGeo = new CylinderGeometry(0.034, 0.034, 0.34, 12);
	const knobGeo = new SphereGeometry(0.075, 16, 12);
	for (let i = 0; i < 3; i += 1) {
		const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
		const spoke = add(handle, new Mesh(spokeGeo, steel));
		spoke.position.set(Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.11);
		spoke.rotation.z = a - Math.PI / 2;
		const knob = add(handle, new Mesh(knobGeo, black));
		knob.position.set(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.11);
	}

	// Back of the door: the lock works. Gears on a plate, and a bar that
	// carries the bolts.
	const back = -DOOR_T / 2;
	const works = add(face, new Mesh(box(1.1, 1.45, 0.04, 0.03), paintLight));
	works.position.set(-0.05, 0, back - 0.02);
	const toothGeo = new BoxGeometry(0.07, 0.06, 0.05);
	const pinGeo = new CylinderGeometry(0.04, 0.04, 0.08, 12);
	const gear = (radius: number, x: number, y: number) => {
		const g = add(face, new Group());
		g.position.set(x, y, back - 0.07);
		const disc = add(
			g,
			new Mesh(new CylinderGeometry(radius, radius, 0.05, 24), brass)
		);
		disc.rotation.x = Math.PI / 2;
		const teeth = Math.round(radius * 60);
		for (let i = 0; i < teeth; i += 1) {
			const a = (i / teeth) * Math.PI * 2;
			const tooth = add(g, new Mesh(toothGeo, brass));
			tooth.position.set(
				Math.cos(a) * (radius + 0.025),
				Math.sin(a) * (radius + 0.025),
				0
			);
			tooth.rotation.z = a;
		}
		const pin = add(g, new Mesh(pinGeo, steel));
		pin.rotation.x = Math.PI / 2;
	};
	gear(0.2, -0.1, 0.25);
	gear(0.13, -0.33, -0.12);
	gear(0.17, -0.1, -0.42);
	const bar = add(face, new Mesh(box(0.1, 1.5, 0.06, 0.03), steel));
	bar.position.set(DOOR_W / 2 - 0.28, 0, back - 0.06);

	// Bolts in the free edge of the door.
	const boltLen = 0.32;
	const boltIn = DOOR_W / 2 - boltLen / 2 + 0.015;
	// Locked, a bolt reaches 0.12 into the wall, never through it.
	const boltOut = DOOR_W / 2 - boltLen / 2 + 0.12;
	const boltGeo = new CylinderGeometry(0.065, 0.065, boltLen, 20);
	const bolts = [-0.62, 0, 0.62].map((y) => {
		const bolt = add(face, new Mesh(boltGeo, steel));
		bolt.rotation.z = Math.PI / 2;
		bolt.position.set(boltOut, y, 0);
		return bolt;
	});

	// Soft contact shadow in a pool of light, and smoke puffs. The light is
	// near white: a light card hides it, a dark one shows a lit floor.
	const dot = softDot();
	const glow = new MeshBasicMaterial({
		color: "#fff8ee",
		depthWrite: false,
		map: dot,
		opacity: 0.24,
		transparent: true,
	});
	const lit = add(root, new Mesh(new PlaneGeometry(4.4, 2.6), glow));
	lit.rotation.x = -Math.PI / 2;
	lit.position.y = FLOOR_Y + 0.004;
	lit.renderOrder = -2;
	lit.userData.noOutline = true;
	const shadow = new MeshBasicMaterial({
		color: "#000000",
		depthWrite: false,
		map: dot,
		opacity: 0.5,
		transparent: true,
	});
	const ground = add(root, new Mesh(new PlaneGeometry(3.3, 2.5), shadow));
	ground.rotation.x = -Math.PI / 2;
	ground.position.y = FLOOR_Y + 0.005;
	ground.renderOrder = -1;
	ground.userData.noOutline = true;
	const puffGeo = new IcosahedronGeometry(0.32, 3);
	const puffs = [toon("#f3efe6"), toon("#c9c2b5"), toon("#ffb347")];
	const smoke = Array.from({ length: 14 }, (_, i) => {
		const puff = add(root, new Mesh(puffGeo, puffs[i % 3]));
		puff.userData.dir = new Vector3(
			Math.cos(i * 2.4) * (0.6 + (i % 4) * 0.2),
			0.4 + (i % 5) * 0.22,
			Math.sin(i * 2.4) * 0.5 + 0.6
		);
		puff.userData.size = 0.7 + (i % 4) * 0.25;
		puff.visible = false;
		return puff;
	});

	addOutlines(root);

	return {
		boltIn,
		boltOut,
		bolts,
		dial,
		dispose: () => disposeTree(root),
		door,
		glow,
		handle,
		inner,
		ledGreen,
		ledRed,
		paint,
		root,
		shadow,
		smoke,
	};
}
