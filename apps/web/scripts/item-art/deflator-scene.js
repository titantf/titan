// The Deflator (titan#1062), built in code on the shared item stage
// (item-art-stage.js).
//
//   pump     a red hand pump with gold bands, a T-handle pulled up and a
//            gauge whose needle has dropped to the bottom
//   hose     a black hose curling from the foot of the pump to a
//            sagging head-shaped balloon with a sleepy face
import {
	CatmullRomCurve3,
	CylinderGeometry,
	Group,
	LatheGeometry,
	Mesh,
	MeshPhysicalMaterial,
	SphereGeometry,
	TorusGeometry,
	TubeGeometry,
	Vector2,
	Vector3,
} from "three";
import { canvas2d, colorTexture } from "./item-art-stage.js";

/** Pump body: radius and height (centred on its own origin). */
const PUMP = { h: 1.12, r: 0.29, x: -0.44 };
/** The little balloon on the end of the hose. */
const BALLOON = new Vector3(0.6, 0.02, 0.1);
const HEAD = 0.42;

const paint = (color, extra = {}) =>
	new MeshPhysicalMaterial({
		clearcoat: 0.6,
		clearcoatRoughness: 0.25,
		color,
		roughness: 0.4,
		...extra,
	});

const red = paint(0xc8_3a_2e);
const gold = paint(0xf0_bc_4c, {
	emissive: 0x5a_30_04,
	emissiveIntensity: 0.3,
	metalness: 0.85,
	roughness: 0.3,
});
const steel = paint(0xb8_c0_c8, { metalness: 0.9, roughness: 0.3 });
const rubber = paint(0x26_22_22, { clearcoat: 0.2, roughness: 0.6 });

/** The gauge face: white dial, ticks, red low zone, needle on empty. */
function gaugeTexture() {
	const s = 256;
	const [canvas, c] = canvas2d(s, s);
	c.fillStyle = "#f6efe0";
	c.fillRect(0, 0, s, s);
	const cx = s / 2;
	const cy = s / 2;
	c.lineCap = "round";
	c.strokeStyle = "#d03a32";
	c.lineWidth = 22;
	c.beginPath();
	c.arc(cx, cy, s * 0.36, Math.PI * 0.75, Math.PI * 1.05);
	c.stroke();
	c.strokeStyle = "#3b2618";
	c.lineWidth = 8;
	for (let i = 0; i <= 6; i += 1) {
		const a = Math.PI * 0.75 + (i / 6) * Math.PI * 1.5;
		c.beginPath();
		c.moveTo(cx + Math.cos(a) * s * 0.3, cy + Math.sin(a) * s * 0.3);
		c.lineTo(cx + Math.cos(a) * s * 0.42, cy + Math.sin(a) * s * 0.42);
		c.stroke();
	}
	// The needle has dropped to empty.
	const a = Math.PI * 0.82;
	c.lineWidth = 12;
	c.strokeStyle = "#1c1410";
	c.beginPath();
	c.moveTo(cx, cy);
	c.lineTo(cx + Math.cos(a) * s * 0.36, cy + Math.sin(a) * s * 0.36);
	c.stroke();
	c.fillStyle = "#1c1410";
	c.beginPath();
	c.arc(cx, cy, 16, 0, Math.PI * 2);
	c.fill();
	return colorTexture(canvas);
}

/** The balloon's sleepy face, wrapped round a sphere (front, +Z, at u = 0.25). */
function faceTexture() {
	const w = 1024;
	const h = 512;
	const [canvas, c] = canvas2d(w, h);
	c.fillStyle = "#7cc4e8";
	c.fillRect(0, 0, w, h);
	const shade = c.createLinearGradient(0, 0, 0, h);
	shade.addColorStop(0, "rgba(255, 255, 255, 0.25)");
	shade.addColorStop(1, "rgba(0, 40, 80, 0.3)");
	c.fillStyle = shade;
	c.fillRect(0, 0, w, h);
	const fx = w * 0.25;
	const fy = h * 0.5;
	c.strokeStyle = "#1e2a3a";
	c.lineCap = "round";
	c.lineWidth = 16;
	for (const dx of [-60, 60]) {
		c.beginPath();
		c.arc(fx + dx, fy - 20, 26, 0.15 * Math.PI, 0.85 * Math.PI);
		c.stroke();
	}
	c.beginPath();
	c.arc(fx, fy + 80, 34, 1.15 * Math.PI, 1.85 * Math.PI);
	c.stroke();
	return colorTexture(canvas);
}

function buildPump() {
	const pump = new Group();
	const body = new Mesh(
		new CylinderGeometry(PUMP.r, PUMP.r * 1.05, PUMP.h, 48),
		red
	);
	pump.add(body);
	for (const y of [-PUMP.h / 2 + 0.06, PUMP.h / 2 - 0.06]) {
		const band = new Mesh(
			new CylinderGeometry(PUMP.r * 1.1, PUMP.r * 1.1, 0.1, 48),
			gold
		);
		band.position.y = y;
		pump.add(band);
	}
	// The foot the player stands on.
	const foot = new Mesh(new CylinderGeometry(0.5, 0.54, 0.1, 48), rubber);
	foot.position.y = -PUMP.h / 2 - 0.04;
	foot.scale.z = 0.7;
	pump.add(foot);
	// Rod and T-handle, pulled up.
	const rod = new Mesh(new CylinderGeometry(0.06, 0.06, 0.42, 20), steel);
	rod.position.y = PUMP.h / 2 + 0.21;
	const handle = new Mesh(new CylinderGeometry(0.1, 0.1, 0.84, 32), rubber);
	handle.rotation.z = Math.PI / 2;
	handle.position.y = PUMP.h / 2 + 0.44;
	for (const x of [-0.42, 0.42]) {
		const cap = new Mesh(new SphereGeometry(0.115, 24, 16), gold);
		cap.position.set(x, PUMP.h / 2 + 0.44, 0);
		pump.add(cap);
	}
	pump.add(rod, handle);
	// The gauge on the front.
	const gauge = new Group();
	const dial = new Mesh(
		new CylinderGeometry(0.24, 0.24, 0.04, 48),
		paint(0xff_ff_ff, { map: gaugeTexture(), roughness: 0.3 })
	);
	dial.rotation.x = Math.PI / 2;
	const bezel = new Mesh(new TorusGeometry(0.24, 0.042, 16, 48), gold);
	bezel.position.z = 0.02;
	gauge.add(dial, bezel);
	gauge.position.set(0, 0.1, PUMP.r + 0.05);
	pump.add(gauge);
	pump.position.x = PUMP.x;
	return pump;
}

function buildHose() {
	const curve = new CatmullRomCurve3(
		[
			[PUMP.x + PUMP.r, -PUMP.h / 2 + 0.12, 0],
			[PUMP.x + 0.48, -0.56, 0.16],
			[0.26, -0.68, 0.24],
			[0.52, -0.64, 0.18],
			[BALLOON.x, BALLOON.y - HEAD * 1.2, BALLOON.z],
		].map(([x, y, z]) => new Vector3(x, y, z))
	);
	const hose = new Group();
	hose.add(new Mesh(new TubeGeometry(curve, 64, 0.06, 16), rubber));
	const nozzle = new Mesh(new CylinderGeometry(0.085, 0.1, 0.14, 24), gold);
	nozzle.position.set(BALLOON.x, BALLOON.y - HEAD * 1.12, BALLOON.z);
	hose.add(nozzle);
	return hose;
}

function buildBalloon() {
	const balloon = new Group();
	// A little sagging: wider at the bottom than a round balloon.
	const head = new Mesh(
		new SphereGeometry(HEAD, 48, 32),
		paint(0xff_ff_ff, { map: faceTexture(), roughness: 0.35 })
	);
	head.scale.set(1, 0.9, 1);
	const neck = new Mesh(
		new LatheGeometry(
			[
				[0.05, -0.2],
				[0.04, -0.15],
				[0.07, -0.12],
				[0, -0.1],
			].map(([x, y]) => new Vector2(x, y)),
			24
		),
		paint(0x5c_a8_d0)
	);
	neck.scale.setScalar(HEAD / 0.2);
	balloon.add(head, neck);
	// Its face turns to the viewer, as the pump turns away.
	balloon.rotation.set(0.05, 0.3, -0.14);
	balloon.position.copy(BALLOON);
	return balloon;
}

export const deflator = {
	build() {
		const item = new Group();
		item.add(buildPump(), buildHose(), buildBalloon());
		return item;
	},
	fit: 0.88,
	pose: { x: 0.12, y: -0.35, z: 0 },
};
