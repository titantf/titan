// The five gravestones of the Gravestone Message items (titan#1497), one per
// rarity, like the stones TF2 plants on its Halloween maps: thick, chipped
// slabs on a plinth in a mound of earth, with a dark face for the words
// (components/items/text-prop-art.tsx prints them).
//
//   gravestone-common     a plain round-topped grey stone, cracked
//   gravestone-uncommon   a squared stone overgrown with moss
//   gravestone-rare       a pointed blue slate with a carved skull
//   gravestone-epic       a dark violet stone, a bone skull and two candles
//   gravestone-legendary  white marble in gold, the skull in a top hat
import {
	ConeGeometry,
	CylinderGeometry,
	Group,
	Mesh,
	MeshStandardMaterial,
	Path,
	Shape,
	SphereGeometry,
} from "three";
import { noise } from "./item-art-stage.js";
import {
	ball,
	frame,
	paint,
	planar,
	polygon,
	roundedRect,
	skull,
	slab,
	wordFace,
} from "./text-prop-parts.js";

/** Half the stone's width and the top of its plinth. */
const HALF = 0.98;
const DEPTH = 0.36;

/** The same outline drawn `d` further in, for the stone, frame and face. */
const TOPS = {
	round: (d, path) => {
		const w = HALF - d;
		path.moveTo(-w, d);
		path.lineTo(w, d);
		path.lineTo(w, 1.2);
		path.bezierCurveTo(w, 1.86 - d * 0.9, w * 0.55, 2.04 - d, 0, 2.04 - d);
		path.bezierCurveTo(-w * 0.55, 2.04 - d, -w, 1.86 - d * 0.9, -w, 1.2);
		path.lineTo(-w, d);
		return path;
	},
	shoulder: (d, path) => {
		const w = HALF - d;
		path.moveTo(-w, d);
		path.lineTo(w, d);
		path.lineTo(w, 1.5 - d);
		path.lineTo(0.68 - d * 0.6, 1.5 - d);
		path.quadraticCurveTo(0.64 - d * 0.6, 2 - d, 0, 2 - d);
		path.quadraticCurveTo(-0.64 + d * 0.6, 2 - d, -0.68 + d * 0.6, 1.5 - d);
		path.lineTo(-w, 1.5 - d);
		path.lineTo(-w, d);
		return path;
	},
	pointed: (d, path) => {
		const w = HALF - d;
		path.moveTo(-w, d);
		path.lineTo(w, d);
		path.lineTo(w, 1.15);
		path.quadraticCurveTo(w, 1.8 - d, 0, 2.26 - d * 1.25);
		path.quadraticCurveTo(-w, 1.8 - d, -w, 1.15);
		path.lineTo(-w, d);
		return path;
	},
};

const EARTH = paint("#5b4029", 5, { dark: 0.3, specks: 160 });
const GRASS = new MeshStandardMaterial({ color: 0x6f_8a_3a, roughness: 0.9 });
const MOSS = paint("#6d8238", 21, { dark: 0.3, light: 0.25, specks: 200 });
const CRACK = new MeshStandardMaterial({ color: 0x2c_28_26, roughness: 1 });

/** The mound the stone stands in, with a few tufts of grass. */
function mound(seed, tufts = 9) {
	const g = new Group();
	const heap = new Mesh(new SphereGeometry(1, 48, 24), EARTH);
	heap.scale.set(1.26, 0.2, 0.52);
	heap.position.set(0, -0.24, 0.24);
	g.add(heap);
	const rand = noise(seed);
	for (let i = 0; i < tufts; i += 1) {
		const x = (i / (tufts - 1)) * 2.1 - 1.05 + (rand() - 0.5) * 0.12;
		for (let k = 0; k < 4; k += 1) {
			const tall = 0.13 + rand() * 0.12;
			const blade = new Mesh(new ConeGeometry(0.03, tall, 5), GRASS);
			blade.position.set(
				x + (k - 1.5) * 0.045,
				-0.13 + tall / 2 - Math.abs(x) * 0.07,
				0.6 - Math.abs(x) * 0.2 + rand() * 0.08
			);
			blade.rotation.z = (1.5 - k) * 0.24;
			g.add(blade);
		}
	}
	return g;
}

/** A crack or chip: a thin dark sliver just over the stone. */
function crack(points, z) {
	const left = points.map(([x, y], i) => [x - 0.012 * (points.length - i), y]);
	const right = points
		.map(([x, y], i) => [x + 0.012 * (points.length - i), y - 0.01])
		.reverse();
	const mesh = new Mesh(slab(polygon([...left, ...right]), 0.012, 0), CRACK);
	mesh.position.z = z;
	return mesh;
}

/** Stone, raised frame, dark word face, plinth and mound. */
export function stone({ frameMaterial, material, seed, top }) {
	const g = new Group();
	const outline = TOPS[top];
	g.add(new Mesh(slab(outline(0.03, new Shape()), DEPTH, 0.05), material));
	const rim = frame(
		outline(0.05, new Shape()),
		outline(0.19, new Path()),
		0.12,
		0.035,
		frameMaterial ?? material
	);
	rim.position.z = DEPTH - 0.05;
	g.add(rim, wordFace(outline(0.16, new Shape()), DEPTH + 0.002));
	const plinth = new Mesh(
		slab(roundedRect(2.34, 0.26, 0.04, 0, -0.06), 0.62, 0.05),
		material
	);
	plinth.position.z = -0.12;
	g.add(plinth, mound(seed));
	return g;
}

/** A lit candle, its wax run down the side. */
function candle(x, tall) {
	const g = new Group();
	const wax = paint("#e9dcc0", 8, { dark: 0.12 });
	const body = new Mesh(new CylinderGeometry(0.085, 0.1, tall, 20), wax);
	body.position.y = tall / 2;
	const flame = new Mesh(
		new SphereGeometry(0.065, 20, 16),
		new MeshStandardMaterial({
			color: 0xff_b0_3a,
			emissive: 0xff_8a_1a,
			emissiveIntensity: 0.9,
		})
	);
	flame.scale.y = 1.9;
	flame.position.y = tall + 0.12;
	g.add(body, flame, ball(0.04, wax, 0.07, tall * 0.72, 0.07));
	g.position.set(x, 0.05, 0.48);
	return g;
}

/** Moss as flat cushions over the top edge and a corner. */
function moss() {
	const g = new Group();
	const spots = [
		[-0.86, 1.46, 0.2, 0.1],
		[-0.62, 1.54, 0.2, 0.12],
		[-0.42, 1.8, 0.2, 0.1],
		[-0.16, 1.95, 0.24, 0.1],
		[-0.9, 1.26, 0.09, 0.17],
		[-0.9, 1.02, 0.07, 0.12],
		[0.86, 0.2, 0.16, 0.18],
		[0.92, 0.46, 0.08, 0.17],
		[0.62, 0.08, 0.22, 0.09],
	];
	for (const [x, y, w, h] of spots) {
		const pad = new Mesh(planar(new SphereGeometry(1, 24, 16)), MOSS);
		pad.scale.set(w, h, 0.17);
		pad.position.set(x, y, DEPTH - 0.02);
		g.add(pad);
	}
	return g;
}

/** A Mann Co. gentleman's top hat with a band. */
function topHat(r, cloth, band) {
	const g = new Group();
	const brim = new Mesh(
		new CylinderGeometry(r * 1.35, r * 1.35, r * 0.14, 40),
		cloth
	);
	const crown = new Mesh(
		new CylinderGeometry(r * 0.92, r * 0.78, r * 1.2, 40),
		cloth
	);
	crown.position.y = r * 0.62;
	const ribbon = new Mesh(
		new CylinderGeometry(r * 0.84, r * 0.82, r * 0.28, 40),
		band
	);
	ribbon.position.y = r * 0.24;
	g.add(brim, crown, ribbon);
	return g;
}

const scene = (build) => ({
	build,
	/** Where the words go, in model units: centre, width and height. */
	face: { h: 1.16, w: 1.52, x: 0, y: 0.86, z: DEPTH + 0.02 },
	fit: 0.94,
	pose: { x: 0.06, y: -0.2, z: -0.02 },
});

export const gravestoneCommon = scene(() => {
	const g = stone({
		material: paint("#a09a90", 3, { dark: 0.3, light: 0.3, specks: 220 }),
		seed: 1,
		top: "round",
	});
	const front = DEPTH + 0.075;
	g.add(
		crack(
			[
				[0.52, 1.92],
				[0.56, 1.78],
				[0.5, 1.7],
			],
			front
		),
		crack(
			[
				[-0.96, 0.78],
				[-0.88, 0.7],
				[-0.9, 0.58],
				[-0.83, 0.5],
			],
			front
		)
	);
	return g;
});

export const gravestoneUncommon = scene(() => {
	const g = stone({
		material: paint("#8d9382", 7, { dark: 0.32, light: 0.26, specks: 240 }),
		seed: 2,
		top: "shoulder",
	});
	g.add(moss());
	return g;
});

export const gravestoneRare = scene(() => {
	const slate = paint("#66809a", 9, { dark: 0.32, light: 0.26, specks: 160 });
	const g = stone({ material: slate, seed: 3, top: "pointed" });
	const head = skull(0.21, paint("#93abc0", 12, { dark: 0.2 }));
	head.position.set(0, 1.72, DEPTH);
	g.add(head);
	return g;
});

export const gravestoneEpic = scene(() => {
	const g = stone({
		frameMaterial: paint("#7d5b95", 14, { dark: 0.3, light: 0.25 }),
		material: paint("#5c4a70", 13, { dark: 0.34, light: 0.24, specks: 160 }),
		seed: 4,
		top: "shoulder",
	});
	const head = skull(0.3, paint("#e6d9bd", 15, { dark: 0.22 }));
	head.position.set(0, 1.86, DEPTH + 0.02);
	g.add(head, candle(-1.05, 0.42), candle(1.05, 0.28));
	return g;
});

export const gravestoneLegendary = scene(() => {
	const gold = paint("#e2a93a", 17, { dark: 0.24, light: 0.3, metal: 0.4 });
	const g = stone({
		frameMaterial: gold,
		material: paint("#e8e2d6", 16, { dark: 0.12, light: 0.2 }),
		seed: 5,
		top: "round",
	});
	const head = skull(0.27, gold);
	head.position.set(0, 1.84, DEPTH + 0.04);
	const hat = topHat(
		0.27,
		paint("#2e2a33", 18, { light: 0.2 }),
		paint("#b8383b", 19, {})
	);
	hat.position.set(0.03, 2.08, DEPTH + 0.1);
	hat.rotation.z = -0.14;
	hat.rotation.x = 0.12;
	const strip = new Mesh(
		slab(roundedRect(2.42, 0.1, 0.03, 0, 0.07), 0.66, 0.03),
		gold
	);
	strip.position.z = -0.14;
	g.add(head, hat, strip);
	return g;
});
