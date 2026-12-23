// The Bounty Balloon (titan#1247), built in code on the shared item stage
// (item-art-stage.js): a pink party balloon with a gold coin on its front, a
// knot below and a curling string.
import {
	CatmullRomCurve3,
	CylinderGeometry,
	Group,
	LatheGeometry,
	Mesh,
	MeshPhysicalMaterial,
	TorusGeometry,
	TubeGeometry,
	Vector2,
	Vector3,
} from "three";
import { canvas2d, colorTexture } from "./item-art-stage.js";

const paint = (color, extra = {}) =>
	new MeshPhysicalMaterial({
		clearcoat: 0.6,
		clearcoatRoughness: 0.25,
		color,
		roughness: 0.4,
		...extra,
	});

const pink = paint(0xe0_4f_8f);
const gold = paint(0xf0_bc_4c, {
	emissive: 0x5a_30_04,
	emissiveIntensity: 0.3,
	metalness: 0.85,
	roughness: 0.3,
});
const string = paint(0xf2_e6_cc, { clearcoat: 0.1, roughness: 0.8 });

/** Half the balloon's outline, bottom to top: narrow at the knot. */
const OUTLINE = [
	[0.05, -0.8],
	[0.16, -0.72],
	[0.38, -0.48],
	[0.56, -0.18],
	[0.64, 0.12],
	[0.6, 0.4],
	[0.44, 0.64],
	[0.22, 0.77],
	[0, 0.8],
];

/** The coin's face: a dark star on gold. */
function starTexture() {
	const s = 256;
	const [canvas, c] = canvas2d(s, s);
	c.fillStyle = "#f3c659";
	c.fillRect(0, 0, s, s);
	c.fillStyle = "#8a4b12";
	c.beginPath();
	for (let i = 0; i < 10; i += 1) {
		const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
		const r = s * (i % 2 === 0 ? 0.36 : 0.15);
		c.lineTo(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r);
	}
	c.closePath();
	c.fill();
	return colorTexture(canvas);
}

function buildBalloon() {
	const curve = new CatmullRomCurve3(
		OUTLINE.map(([x, y]) => new Vector3(x, y, 0))
	);
	const points = curve
		.getPoints(64)
		.map((p) => new Vector2(Math.max(p.x, 0), p.y));
	const balloon = new Group();
	balloon.add(new Mesh(new LatheGeometry(points, 64), pink));
	const knot = new Mesh(new CylinderGeometry(0.05, 0.13, 0.13, 32), pink);
	knot.position.y = -0.85;
	balloon.add(knot);
	return balloon;
}

function buildCoin() {
	const coin = new Group();
	const face = new Mesh(
		new CylinderGeometry(0.3, 0.3, 0.06, 64),
		paint(0xff_ff_ff, { map: starTexture(), roughness: 0.35 })
	);
	face.rotation.set(Math.PI / 2, Math.PI / 2, 0);
	const rim = new Mesh(new TorusGeometry(0.3, 0.045, 20, 64), gold);
	rim.position.z = 0.02;
	coin.add(face, rim);
	coin.position.set(0, 0.1, 0.64);
	return coin;
}

function buildString() {
	const curve = new CatmullRomCurve3(
		[
			[0, -0.88, 0],
			[0.1, -1.02, 0.06],
			[-0.1, -1.18, 0.04],
			[0.12, -1.34, 0],
			[-0.02, -1.5, 0.04],
		].map(([x, y, z]) => new Vector3(x, y, z))
	);
	return new Mesh(new TubeGeometry(curve, 64, 0.028, 12), string);
}

export const bountyBalloon = {
	build() {
		const item = new Group();
		item.add(buildBalloon(), buildCoin(), buildString());
		return item;
	},
	fit: 0.92,
	pose: { x: 0.08, y: -0.3, z: -0.1 },
};
