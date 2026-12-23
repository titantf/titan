// The Slender Special Round Disc (titan#1428), built in code on the shared
// item stage (item-art-stage.js): a red record half out of its
// paper sleeve. The sleeve shows the round it starts (titan#1497): a foggy
// pine wood at night with someone tall in it.
import {
	BoxGeometry,
	CircleGeometry,
	Group,
	LatheGeometry,
	Mesh,
	MeshPhysicalMaterial,
	Vector2,
} from "three";
import { canvas2d, colorTexture, noise } from "./item-art-stage.js";

/** Half the thickness, and the label's share of the radius. */
const DISC = { half: 0.055, label: 0.36 };
/** The sleeve: half its side, and its thickness. */
const SLEEVE = { half: 1.02, thick: 0.12 };

/** A pine standing on `y`, `h` tall, as stacked triangles. */
function pine(c, x, y, h) {
	c.fillRect(x - h * 0.02, y - h * 0.2, h * 0.04, h * 0.2);
	for (let i = 0; i < 4; i += 1) {
		const foot = y - h * (0.12 + i * 0.2);
		const half = h * (0.21 - i * 0.042);
		c.beginPath();
		c.moveTo(x - half, foot);
		c.lineTo(x, foot - h * 0.32);
		c.lineTo(x + half, foot);
		c.closePath();
		c.fill();
	}
}

/** The tall faceless figure in a suit, standing on `y`. */
function figure(c, x, y, h) {
	c.fillStyle = "#16181a";
	c.beginPath();
	c.moveTo(x - h * 0.09, y - h * 0.8);
	c.lineTo(x + h * 0.09, y - h * 0.8);
	c.lineTo(x + h * 0.11, y - h * 0.36);
	c.lineTo(x + h * 0.075, y - h * 0.36);
	c.lineTo(x + h * 0.055, y);
	c.lineTo(x + h * 0.012, y);
	c.lineTo(x, y - h * 0.4);
	c.lineTo(x - h * 0.012, y);
	c.lineTo(x - h * 0.055, y);
	c.lineTo(x - h * 0.075, y - h * 0.36);
	c.lineTo(x - h * 0.11, y - h * 0.36);
	c.closePath();
	c.fill();
	c.fillStyle = "#e6e2d2";
	c.beginPath();
	c.ellipse(x, y - h * 0.89, h * 0.05, h * 0.085, 0, 0, Math.PI * 2);
	c.fill();
	// Shirt and tie.
	c.beginPath();
	c.moveTo(x - h * 0.03, y - h * 0.8);
	c.lineTo(x + h * 0.03, y - h * 0.8);
	c.lineTo(x, y - h * 0.64);
	c.closePath();
	c.fill();
	c.fillStyle = "#8c2f2f";
	c.fillRect(x - h * 0.008, y - h * 0.79, h * 0.016, h * 0.14);
}

/** The wood at night, in a square of half side `r` round `mid`. */
function wood(c, mid, r) {
	c.save();
	c.beginPath();
	c.rect(mid - r, mid - r, r * 2, r * 2);
	c.clip();
	const sky = c.createLinearGradient(0, mid - r, 0, mid + r);
	sky.addColorStop(0, "#4f7f83");
	sky.addColorStop(1, "#c3d2ae");
	c.fillStyle = sky;
	c.fillRect(mid - r, mid - r, r * 2, r * 2);
	c.fillStyle = "#e9e4c6";
	c.beginPath();
	c.arc(mid + r * 0.42, mid - r * 0.5, r * 0.15, 0, Math.PI * 2);
	c.fill();
	c.fillStyle = "#6f8179";
	for (const [x, h] of [
		[-0.55, 0.8],
		[-0.25, 0.65],
		[0.05, 0.72],
		[0.35, 0.62],
		[0.7, 0.85],
	]) {
		pine(c, mid + r * x, mid + r * 0.55, r * h);
	}
	c.fillStyle = "#2f3b38";
	pine(c, mid - r * 0.62, mid + r * 0.8, r * 1.35);
	pine(c, mid + r * 0.66, mid + r * 0.82, r * 1.2);
	c.fillStyle = "#4b5a53";
	c.beginPath();
	c.ellipse(mid, mid + r * 1.12, r * 1.3, r * 0.5, 0, 0, Math.PI * 2);
	c.fill();
	figure(c, mid - r * 0.02, mid + r * 0.76, r * 1.25);
	c.restore();
}

/** The face: grooves, the sheen across them, and the label. */
function faceTexture() {
	const s = 2048;
	const mid = s / 2;
	const [canvas, c] = canvas2d(s, s);
	c.fillStyle = "#a3262a";
	c.fillRect(0, 0, s, s);
	const sheen = c.createConicGradient(0.5, mid, mid);
	for (const [at, alpha] of [
		[0, 0],
		[0.1, 0.16],
		[0.2, 0],
		[0.5, 0],
		[0.6, 0.16],
		[0.7, 0],
		[1, 0],
	]) {
		sheen.addColorStop(at, `rgba(255, 214, 190, ${alpha * 1.6})`);
	}
	c.fillStyle = sheen;
	c.fillRect(0, 0, s, s);
	const rand = noise(77);
	for (let r = DISC.label + 0.06; r < 0.95; r += 0.009) {
		const gap = Math.abs(((r * 10) % 1.7) - 0.8) < 0.05;
		c.strokeStyle = `rgba(58, 6, 12, ${gap ? 0.7 : 0.18 + rand() * 0.25})`;
		c.lineWidth = gap ? 9 : 4;
		c.beginPath();
		c.arc(mid, mid, r * mid, 0, Math.PI * 2);
		c.stroke();
	}
	c.fillStyle = "#ecdfb8";
	c.beginPath();
	c.arc(mid, mid, DISC.label * mid, 0, Math.PI * 2);
	c.fill();
	c.fillStyle = "#100e10";
	c.beginPath();
	c.arc(mid, mid, mid * 0.035, 0, Math.PI * 2);
	c.fill();
	return colorTexture(canvas);
}

/** The sleeve's front: the picture in a worn cream border. */
function sleeveTexture() {
	const s = 1024;
	const [canvas, c] = canvas2d(s, s);
	c.fillStyle = "#e4d6ae";
	c.fillRect(0, 0, s, s);
	wood(c, s / 2, s * 0.43);
	// The ring an old record wears into its sleeve.
	c.strokeStyle = "rgba(255, 246, 214, 0.16)";
	c.lineWidth = 14;
	c.beginPath();
	c.arc(s / 2, s / 2, s * 0.4, 0, Math.PI * 2);
	c.stroke();
	return colorTexture(canvas);
}

function buildSleeve() {
	const side = SLEEVE.half * 2;
	const paper = new MeshPhysicalMaterial({ color: 0xd8_c8_9c, roughness: 0.8 });
	const front = new MeshPhysicalMaterial({
		map: sleeveTexture(),
		roughness: 0.8,
	});
	return new Mesh(new BoxGeometry(side, side, SLEEVE.thick), [
		paper,
		paper,
		paper,
		paper,
		front,
		paper,
	]);
}

function buildDisc() {
	const { half } = DISC;
	const disc = new Group();
	const edge = new Mesh(
		new LatheGeometry(
			[
				[0.96, -half],
				[0.99, -half * 0.8],
				[1, -half * 0.4],
				[1, half * 0.4],
				[0.99, half * 0.8],
				[0.96, half],
			].map(([r, y]) => new Vector2(r, y)),
			160
		),
		new MeshPhysicalMaterial({ color: 0x8c_22_26, roughness: 0.65 })
	);
	edge.rotation.x = Math.PI / 2;
	const face = new Mesh(
		new CircleGeometry(0.965, 160),
		new MeshPhysicalMaterial({ map: faceTexture(), roughness: 0.65 })
	);
	face.position.z = half;
	disc.add(edge, face);
	disc.position.set(0.72, 0.06, 0);
	disc.scale.setScalar(0.96);
	const item = new Group();
	item.add(disc, buildSleeve());
	return item;
}

export const slenderDisc = {
	build: buildDisc,
	fit: 0.92,
	pose: { x: 0.1, y: -0.34, z: 0.09 },
};
