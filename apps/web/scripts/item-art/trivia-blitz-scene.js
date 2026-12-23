// The Trivia Blitz (titan#1246), built in code on the shared item stage
// (item-art-stage.js): a thick yellow speech bubble with a raised dark
// question mark.
import {
	CatmullRomCurve3,
	ExtrudeGeometry,
	Group,
	Mesh,
	MeshPhysicalMaterial,
	Shape,
	SphereGeometry,
	TubeGeometry,
	Vector3,
} from "three";

const paint = (color, extra = {}) =>
	new MeshPhysicalMaterial({ color, roughness: 0.6, ...extra });

const yellow = paint(0xf0_b8_38);
const cream = paint(0xf6_ea_cc);
const ink = paint(0x4a_2c_1a);

/** A rounded box `w` x `h` around the middle, with a tail at the lower left. */
function bubbleShape(w, h, r) {
	const x = w / 2;
	const y = h / 2;
	const s = new Shape();
	s.moveTo(-x + r, y);
	s.lineTo(x - r, y);
	s.quadraticCurveTo(x, y, x, y - r);
	s.lineTo(x, -y + r);
	s.quadraticCurveTo(x, -y, x - r, -y);
	s.lineTo(-x * 0.1, -y);
	s.lineTo(-x * 0.62, -y - h * 0.3);
	s.lineTo(-x * 0.5, -y);
	s.lineTo(-x + r, -y);
	s.quadraticCurveTo(-x, -y, -x, -y + r);
	s.lineTo(-x, y - r);
	s.quadraticCurveTo(-x, y, -x + r, y);
	return s;
}

function slab(shape, depth, bevel, material) {
	return new Mesh(
		new ExtrudeGeometry(shape, {
			bevelEnabled: true,
			bevelSegments: 8,
			bevelSize: bevel,
			bevelThickness: bevel,
			curveSegments: 24,
			depth,
		}),
		material
	);
}

/** The question mark: a hooked tube with round ends and a ball for its dot. */
function buildMark() {
	const points = [
		[-0.27, 0.22],
		[-0.21, 0.42],
		[0, 0.5],
		[0.22, 0.41],
		[0.27, 0.2],
		[0.14, 0.02],
		[0.01, -0.1],
		[0, -0.24],
	].map(([x, y]) => new Vector3(x, y, 0));
	const mark = new Group();
	mark.add(
		new Mesh(new TubeGeometry(new CatmullRomCurve3(points), 96, 0.095, 24), ink)
	);
	for (const [end, radius] of [
		[points[0], 0.095],
		[points.at(-1), 0.095],
		[new Vector3(0, -0.47, 0), 0.115],
	]) {
		const ball = new Mesh(new SphereGeometry(radius, 32, 24), ink);
		ball.position.copy(end);
		mark.add(ball);
	}
	return mark;
}

export const triviaBlitz = {
	build() {
		const item = new Group();
		const body = slab(bubbleShape(1.7, 1.4, 0.36), 0.26, 0.06, yellow);
		const face = slab(bubbleShape(1.44, 1.14, 0.28), 0.04, 0.02, cream);
		face.position.z = 0.3;
		const mark = buildMark();
		mark.position.z = 0.4;
		item.add(body, face, mark);
		return item;
	},
	fit: 0.88,
	pose: { x: 0.12, y: -0.42, z: 0.06 },
};
