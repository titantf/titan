// The Bounty Head (titan#52), built in code on the shared item stage
// (item-art-stage.js): a brass head in a helmet, mounted on a walnut trophy
// shield with a blank nameplate. It stands for every head in the shop and the
// feeds; the site draws the victim's own head in 3D on the copy itself.
import {
	CapsuleGeometry,
	CatmullRomCurve3,
	DoubleSide,
	ExtrudeGeometry,
	Group,
	LatheGeometry,
	Mesh,
	MeshStandardMaterial,
	RepeatWrapping,
	Shape,
	SphereGeometry,
	TubeGeometry,
	Vector2,
	Vector3,
} from "three";
import { canvas2d, colorTexture, noise } from "./item-art-stage.js";

const metal = (color, extra = {}) =>
	new MeshStandardMaterial({
		color,
		metalness: 0.4,
		roughness: 0.62,
		...extra,
	});

const brass = metal(0xe2_b4_50);
const helmetBrass = metal(0xcf_98_38, { side: DoubleSide });
const darkBrass = metal(0x9a_67_28);

const ball = new SphereGeometry(1, 64, 48);

/** Walnut: long wavy grain lines, dark and light, on brown. */
function walnut() {
	const s = 1024;
	const [canvas, c] = canvas2d(s, s);
	const rnd = noise(7);
	c.fillStyle = "#7a4526";
	c.fillRect(0, 0, s, s);
	for (let i = 0; i < 150; i += 1) {
		const x = rnd() * s;
		const sway = 8 + rnd() * 22;
		const phase = rnd() * 6;
		c.strokeStyle =
			rnd() > 0.5
				? `rgba(50,24,10,${0.08 + rnd() * 0.2})`
				: `rgba(190,120,70,${0.05 + rnd() * 0.12})`;
		c.lineWidth = 2 + rnd() * 9;
		c.beginPath();
		for (let y = 0; y <= s; y += 16) {
			c.lineTo(x + Math.sin(y / 190 + phase) * sway, y);
		}
		c.stroke();
	}
	const map = colorTexture(canvas);
	map.wrapS = RepeatWrapping;
	map.wrapT = RepeatWrapping;
	map.repeat.set(0.28, 0.28);
	map.offset.set(0.5, 0.5);
	return new MeshStandardMaterial({ map, roughness: 0.62 });
}

/** The shield's outline, `k` times its full size. */
function shieldShape(k) {
	const p = new Shape();
	p.moveTo(0, 1.72 * k);
	p.bezierCurveTo(0.35 * k, 1.5 * k, 0.85 * k, 1.42 * k, 1.38 * k, 1.5 * k);
	p.bezierCurveTo(1.52 * k, 0.6 * k, 1.5 * k, -0.9 * k, 0, -1.82 * k);
	p.bezierCurveTo(-1.5 * k, -0.9 * k, -1.52 * k, 0.6 * k, -1.38 * k, 1.5 * k);
	p.bezierCurveTo(-0.85 * k, 1.42 * k, -0.35 * k, 1.5 * k, 0, 1.72 * k);
	return p;
}

/** A flat shape made solid, with rounded edges, its back at `z`. */
function solid(shape, material, { bevel, depth, z }) {
	const geometry = new ExtrudeGeometry(shape, {
		bevelEnabled: true,
		bevelSegments: 8,
		bevelSize: bevel,
		bevelThickness: bevel,
		curveSegments: 48,
		depth,
	});
	const mesh = new Mesh(geometry, material);
	mesh.position.z = z;
	return mesh;
}

function buildShield() {
	const wood = walnut();
	const band = shieldShape(0.9);
	band.holes.push(shieldShape(0.85));
	const shield = new Group();
	shield.add(
		solid(shieldShape(1), wood, { bevel: 0.1, depth: 0.16, z: -0.3 }),
		solid(band, brass, { bevel: 0.022, depth: 0.05, z: -0.05 }),
		solid(shieldShape(0.8), wood, { bevel: 0.05, depth: 0.02, z: -0.06 })
	);
	return shield;
}

/** An egg-shaped lump at `at`, `size` from its centre to each side. */
function lump(material, at, size) {
	const mesh = new Mesh(ball, material);
	mesh.position.set(...at);
	mesh.scale.set(...size);
	return mesh;
}

/** A rounded bar at `at`, turned by `turn`. */
function bar(material, [radius, length], at, turn) {
	const mesh = new Mesh(new CapsuleGeometry(radius, length, 12, 24), material);
	mesh.position.set(...at);
	mesh.rotation.set(...turn);
	return mesh;
}

/** A shape turned on its axis, from [radius, height] points. */
const lathe = (points, material) =>
	new Mesh(
		new LatheGeometry(
			points.map(([x, y]) => new Vector2(x, y)),
			96
		),
		material
	);

function buildFace() {
	const face = new Group();
	const neck = lathe(
		[
			[0, -1.02],
			[0.62, -1.02],
			[0.66, -0.96],
			[0.62, -0.9],
			[0.44, -0.84],
			[0.38, -0.7],
			[0.38, -0.35],
			[0, -0.3],
		],
		brass
	);
	neck.position.set(0, 0.05, -0.12);
	face.add(
		neck,
		lump(brass, [0, 0.1, 0], [0.56, 0.68, 0.62]),
		lump(brass, [0, -0.3, 0.17], [0.43, 0.34, 0.42]),
		lump(brass, [0, -0.42, 0.42], [0.19, 0.14, 0.16]),
		bar(brass, [0.085, 0.2], [0, 0.02, 0.63], [-0.32, 0, 0]),
		lump(brass, [0, -0.07, 0.7], [0.125, 0.09, 0.1]),
		bar(darkBrass, [0.03, 0.2], [0, -0.25, 0.565], [0, 0, Math.PI / 2])
	);
	for (const side of [-1, 1]) {
		face.add(
			lump(brass, [side * 0.56, -0.02, -0.02], [0.09, 0.19, 0.13]),
			lump(darkBrass, [side * 0.21, 0.1, 0.52], [0.13, 0.075, 0.07])
		);
	}
	return face;
}

/** The helmet: a dome and a flared brim, with a strap under the chin. */
function buildHelmet() {
	const dome = Array.from({ length: 41 }, (_, i) => {
		const a = (i / 40) * (Math.PI / 2);
		return [Math.sin(a) * 0.74, Math.cos(a) * 0.68];
	});
	const shell = lathe(
		[
			...dome,
			[0.78, -0.1],
			[0.88, -0.17],
			[0.9, -0.2],
			[0.87, -0.22],
			[0.74, -0.16],
			[0.68, -0.02],
		],
		helmetBrass
	);
	shell.position.y = 0.44;
	shell.scale.set(0.92, 1, 1.03);
	const strap = new CatmullRomCurve3(
		[
			[-0.6, 0.25, 0.05],
			[-0.585, -0.1, 0.12],
			[-0.44, -0.42, 0.24],
			[0, -0.585, 0.36],
			[0.44, -0.42, 0.24],
			[0.585, -0.1, 0.12],
			[0.6, 0.25, 0.05],
		].map(([x, y, z]) => new Vector3(x, y, z))
	);
	const helmet = new Group();
	helmet.add(shell, new Mesh(new TubeGeometry(strap, 96, 0.04, 12), darkBrass));
	return helmet;
}

function buildNameplate() {
	const w = 0.56;
	const h = 0.15;
	const r = 0.05;
	const p = new Shape();
	p.moveTo(-w + r, -h);
	p.lineTo(w - r, -h);
	p.quadraticCurveTo(w, -h, w, -h + r);
	p.lineTo(w, h - r);
	p.quadraticCurveTo(w, h, w - r, h);
	p.lineTo(-w + r, h);
	p.quadraticCurveTo(-w, h, -w, h - r);
	p.lineTo(-w, -h + r);
	p.quadraticCurveTo(-w, -h, -w + r, -h);
	const plate = new Group();
	plate.add(
		solid(p, brass, { bevel: 0.025, depth: 0.03, z: 0.02 }),
		lump(darkBrass, [-0.46, 0, 0.085], [0.045, 0.045, 0.03]),
		lump(darkBrass, [0.46, 0, 0.085], [0.045, 0.045, 0.03])
	);
	plate.position.y = -1.06;
	return plate;
}

export const bountyHead = {
	build() {
		const head = new Group();
		head.add(buildFace(), buildHelmet());
		head.position.set(0, 0.22, 0.55);
		const item = new Group();
		item.add(buildShield(), head, buildNameplate());
		return item;
	},
	fit: 0.94,
	pose: { x: 0.08, y: 0.32, z: 0 },
};
