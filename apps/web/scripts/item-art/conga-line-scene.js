// The Conga Line (titan#1244), built in code on the shared item stage
// (item-art-stage.js).
//
//   drum     a tall conga drum: a barrel of wooden staves with two brass
//            bands, a pale skin on top held by a steel hoop and tuning lugs,
//            and a black rubber foot
//   maracas  a red and a yellow maraca with wooden grips, crossed in front of
//            the drum
import {
	CylinderGeometry,
	Group,
	LatheGeometry,
	Mesh,
	MeshPhysicalMaterial,
	SphereGeometry,
	TorusGeometry,
	Vector2,
} from "three";
import {
	canvas2d,
	colorTexture,
	noise,
	normalFromHeight,
} from "./item-art-stage.js";

/** The barrel's radius at a height (0 is the foot, 1 the skin). */
const BOTTOM = -0.85;
const TOP = 0.8;
const PROFILE = [
	[0, 0.25],
	[0.15, 0.29],
	[0.35, 0.365],
	[0.55, 0.42],
	[0.72, 0.43],
	[0.88, 0.4],
	[1, 0.36],
];
const STAVES = 16;

const paint = (color, extra = {}) =>
	new MeshPhysicalMaterial({
		clearcoat: 0.4,
		clearcoatRoughness: 0.4,
		color,
		roughness: 0.55,
		...extra,
	});

const steel = paint(0xb4_b6_ba, { metalness: 0.7, roughness: 0.35 });
const brass = paint(0xc8_96_3c, { metalness: 0.6, roughness: 0.4 });
const rubber = paint(0x26_24_28, { roughness: 0.8 });
const grip = paint(0x9a_62_34);

/** The barrel's radius at height `t` (0..1), between the profile's points. */
function radiusAt(t) {
	for (let i = 1; i < PROFILE.length; i += 1) {
		const [t0, r0] = PROFILE[i - 1];
		const [t1, r1] = PROFILE[i];
		if (t <= t1) {
			return r0 + ((r1 - r0) * (t - t0)) / (t1 - t0);
		}
	}
	return PROFILE.at(-1)[1];
}

const heightAt = (t) => BOTTOM + (TOP - BOTTOM) * t;

/** Warm red-brown staves with grain, and a groove between two staves. */
function staveTextures() {
	const w = 1024;
	const h = 512;
	const [color, c] = canvas2d(w, h);
	const [height, hc] = canvas2d(w, h);
	hc.fillStyle = "#a0a0a0";
	hc.fillRect(0, 0, w, h);
	const rand = noise(4110);
	const stave = w / STAVES;
	for (let i = 0; i < STAVES; i += 1) {
		const shade = rand() * 26;
		c.fillStyle = `rgb(${158 + shade}, ${70 + shade * 0.7}, ${38 + shade * 0.4})`;
		c.fillRect(i * stave, 0, stave, h);
		for (let g = 0; g < 16; g += 1) {
			c.fillStyle = `rgba(74, 28, 12, ${0.06 + rand() * 0.14})`;
			c.fillRect(i * stave + rand() * stave, 0, 1 + rand() * 2.5, h);
		}
		c.fillStyle = "rgba(50, 20, 10, 0.75)";
		c.fillRect(i * stave - 2, 0, 4, h);
		hc.fillStyle = "#303030";
		hc.fillRect(i * stave - 3, 0, 6, h);
	}
	return {
		map: colorTexture(color),
		normalMap: normalFromHeight(height, 2, true),
	};
}

/** The skin: off-white, a little darker where hands hit it. */
function skinTexture() {
	const [canvas, c] = canvas2d(512, 512);
	c.fillStyle = "#efe2c4";
	c.fillRect(0, 0, 512, 512);
	const rand = noise(1118);
	for (let i = 0; i < 260; i += 1) {
		const a = rand() * Math.PI * 2;
		const d = rand() * 190;
		c.fillStyle = `rgba(150, 112, 66, ${0.03 + rand() * 0.05})`;
		c.beginPath();
		c.arc(
			256 + Math.cos(a) * d,
			256 + Math.sin(a) * d,
			12 + rand() * 30,
			0,
			Math.PI * 2
		);
		c.fill();
	}
	return colorTexture(canvas);
}

/** A flat ring round the drum at height `t`. */
function band(t, tube, material, grow = 1.01) {
	const ring = new Mesh(new TorusGeometry(1, tube, 12, 96), material);
	const r = radiusAt(t) * grow;
	ring.rotation.x = Math.PI / 2;
	// The torus lies in XY before the turn: Z is its height on the drum.
	ring.scale.set(r, r, 1.6);
	ring.position.y = heightAt(t);
	return ring;
}

function buildDrum() {
	const drum = new Group();
	const points = [];
	for (let i = 0; i <= 48; i += 1) {
		points.push(new Vector2(radiusAt(i / 48), heightAt(i / 48)));
	}
	drum.add(
		new Mesh(
			new LatheGeometry(points, 96),
			paint(0xff_ff_ff, { ...staveTextures() })
		)
	);
	const foot = new Mesh(new CylinderGeometry(0.262, 0.27, 0.1, 64), rubber);
	foot.position.y = BOTTOM;
	drum.add(foot, band(0.3, 0.035, brass), band(0.62, 0.03, brass));
	// The skin, a little above the wood, and the steel hoop round it.
	const plain = paint(0xef_e2_c4);
	const skin = new Mesh(new CylinderGeometry(0.375, 0.375, 0.05, 96), [
		plain,
		paint(0xff_ff_ff, { map: skinTexture() }),
		plain,
	]);
	skin.position.y = TOP + 0.02;
	drum.add(skin);
	const hoop = new Mesh(new TorusGeometry(0.4, 0.026, 16, 96), steel);
	hoop.rotation.x = Math.PI / 2;
	hoop.position.y = TOP - 0.01;
	drum.add(hoop);
	// Tuning lugs: a rod from the hoop to a plate on the barrel.
	for (let i = 0; i < 6; i += 1) {
		const lug = new Group();
		const rod = new Mesh(new CylinderGeometry(0.016, 0.016, 0.3, 16), steel);
		rod.position.set(0, TOP - 0.15, 0.45);
		const plate = new Mesh(new CylinderGeometry(0.045, 0.045, 0.09, 24), steel);
		plate.position.set(0, TOP - 0.3, 0.44);
		lug.add(rod, plate);
		lug.rotation.y = (i / 6) * Math.PI * 2 + 0.3;
		drum.add(lug);
	}
	return drum;
}

/** A maraca standing on its grip, head up. */
function buildMaraca(color) {
	const maraca = new Group();
	const head = new Mesh(new SphereGeometry(0.2, 48, 32), paint(color));
	head.scale.y = 1.25;
	head.position.y = 0.34;
	const stripe = new Mesh(
		new TorusGeometry(0.2, 0.016, 12, 64),
		paint(0xf4_ee_e0)
	);
	stripe.rotation.x = Math.PI / 2;
	stripe.position.y = 0.34;
	const handle = new Mesh(new CylinderGeometry(0.045, 0.036, 0.52, 24), grip);
	handle.position.y = -0.1;
	const knob = new Mesh(new SphereGeometry(0.056, 24, 16), grip);
	knob.position.y = -0.37;
	maraca.add(head, stripe, handle, knob);
	return maraca;
}

export const congaLine = {
	build() {
		const item = new Group();
		item.add(buildDrum());
		const red = buildMaraca(0xc8_35_2e);
		red.position.set(-0.14, -0.45, 0.52);
		red.rotation.z = 0.7;
		const yellow = buildMaraca(0xe0_a8_30);
		yellow.position.set(0.14, -0.45, 0.64);
		yellow.rotation.z = -0.7;
		item.add(red, yellow);
		return item;
	},
	fit: 0.86,
	pose: { x: 0.42, y: -0.3, z: 0.08 },
};
