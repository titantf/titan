// Kick Yourself (titan#1497), built in code on the shared item stage
// (item-art-stage.js): one big work boot swung toe first into a yellow star.
// The boot is a skin over rings that follow the leg down and along the foot.
import {
	BufferGeometry,
	CylinderGeometry,
	DoubleSide,
	ExtrudeGeometry,
	Float32BufferAttribute,
	Group,
	Mesh,
	MeshPhysicalMaterial,
	Shape,
	TorusGeometry,
} from "three";

const paint = (color) =>
	new MeshPhysicalMaterial({ color, roughness: 0.65, side: DoubleSide });

/** Rings of the boot: heel side x, y, instep side x, y, half the width. */
const RINGS = [
	[-0.45, 1.02, 0.24, 1.02, 0.31],
	[-0.41, 0.72, 0.19, 0.72, 0.29],
	[-0.39, 0.42, 0.18, 0.44, 0.27],
	[-0.43, 0.14, 0.23, 0.33, 0.28],
	[-0.46, -0.14, 0.34, 0.26, 0.3],
	[-0.4, -0.3, 0.46, 0.21, 0.31],
	[0, -0.3, 0.6, 0.15, 0.33],
	[0.35, -0.3, 0.76, 0.12, 0.36],
	[0.6, -0.3, 0.92, 0.08, 0.36],
	[0.82, -0.3, 1.06, -0.01, 0.31],
	[0.98, -0.3, 1.14, -0.13, 0.2],
	[1.12, -0.26, 1.15, -0.22, 0.03],
];
const LAST = RINGS.length - 1;
/** Points round a ring. */
const ROUND = 48;

/** The ring at `t` (0 to LAST), on a smooth curve through RINGS. */
function ringAt(t) {
	const k = Math.min(LAST - 1, Math.floor(t));
	const f = t - k;
	const [a, b, c, d] = [k - 1, k, k + 1, k + 2].map(
		(i) => RINGS[Math.min(LAST, Math.max(0, i))]
	);
	return b.map(
		(v, i) =>
			v +
			0.5 *
				f *
				(c[i] -
					a[i] +
					f *
						(2 * a[i] -
							5 * v +
							4 * c[i] -
							d[i] +
							f * (3 * (v - c[i]) + d[i] - a[i])))
	);
}

/** The point at `angle` round the ring at `t`, pushed out by `grow`. */
function pointAt(t, angle, grow) {
	const [bx, by, fx, fy, w] = ringAt(t);
	const half = Math.hypot(fx - bx, fy - by) / 2;
	// A rounded box: flatter sides than an ellipse.
	const soft = (v) => Math.sign(v) * Math.abs(v) ** 0.8;
	const along = soft(Math.cos(angle)) * (half + grow);
	const x = (bx + fx) / 2 + ((fx - bx) / (2 * half)) * along;
	const y = (by + fy) / 2 + ((fy - by) / (2 * half)) * along;
	return [x, y, soft(Math.sin(angle)) * (w + grow)];
}

/** A skin over the rings from `from` to `to`; `grow` lifts it off the boot. */
function skin(from, to, grow, color) {
	const steps = Math.max(8, Math.ceil((to - from) * 10));
	const points = [];
	const faces = [];
	for (let i = 0; i <= steps; i += 1) {
		// The edges of a strap or cuff turn in to the boot.
		const lift = i === 0 || i === steps ? 0 : grow;
		for (let j = 0; j < ROUND; j += 1) {
			points.push(
				...pointAt(
					from + ((to - from) * i) / steps,
					(j / ROUND) * Math.PI * 2,
					lift
				)
			);
			if (i < steps) {
				const next = (j + 1) % ROUND;
				const a = i * ROUND + j;
				const b = i * ROUND + next;
				faces.push(a, b, a + ROUND, b, b + ROUND, a + ROUND);
			}
		}
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
	geometry.setIndex(faces);
	geometry.computeVertexNormals();
	return new Mesh(geometry, paint(color));
}

/** A slab in the boot's footprint from x `from` to `to`, its top at `y`. */
function slab(from, to, y, height, color) {
	const outline = [];
	for (let i = 0; i <= 40; i += 1) {
		const x = from + ((to - from) * i) / 40;
		const toe = Math.min(1, Math.max(0, (1.2 - x) / 0.42));
		const heel = Math.min(1, Math.max(0, (x + 0.54) / 0.26));
		const wide = 0.32 + 0.05 * Math.min(1, Math.max(0, x / 0.6));
		const round = (v) => Math.sqrt(1 - (1 - v) ** 2);
		outline.push([x, Math.max(0.02, wide * round(toe) * round(heel))]);
	}
	const shape = new Shape();
	for (const [x, z] of outline) {
		shape.lineTo(x, z);
	}
	for (const [x, z] of outline.reverse()) {
		shape.lineTo(x, -z);
	}
	const mesh = new Mesh(
		new ExtrudeGeometry(shape, {
			bevelSegments: 3,
			bevelSize: 0.025,
			bevelThickness: 0.025,
			depth: height - 0.05,
		}),
		paint(color)
	);
	mesh.rotation.x = Math.PI / 2;
	mesh.position.y = y - 0.025;
	return mesh;
}

/** Laces over the instep, and the ankle strap's square buckle. */
function fittings() {
	const group = new Group();
	for (const t of [0.75, 1.25, 1.75, 2.25, 5.4, 6]) {
		const [, , x, y, w] = ringAt(t);
		const lace = new Mesh(
			new CylinderGeometry(0.035, 0.035, w * 1.15, 12),
			paint(0xe8_d9_b4)
		);
		lace.rotation.x = Math.PI / 2;
		lace.position.set(x, y, 0);
		group.add(lace);
	}
	const [bx, by, fx, fy, w] = ringAt(3.7);
	const buckle = new Mesh(
		new TorusGeometry(0.14, 0.036, 8, 4, Math.PI * 2),
		paint(0xe6_b0_42)
	);
	buckle.rotation.z = Math.PI / 4 + 0.35;
	buckle.position.set((bx + fx) / 2, (by + fy) / 2, w + 0.06);
	group.add(buckle);
	return group;
}

/** The hit: a thick star at the toe. */
function star(radius, depth, color) {
	const shape = new Shape();
	const tips = 9;
	for (let i = 0; i < tips * 2; i += 1) {
		const long = i % 4 === 0 ? 1 : 0.84;
		const r = radius * (i % 2 ? 0.56 : long);
		const a = (i / (tips * 2)) * Math.PI * 2;
		shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
	}
	return new Mesh(
		new ExtrudeGeometry(shape, {
			bevelSegments: 2,
			bevelSize: 0.03,
			bevelThickness: 0.03,
			depth,
		}),
		paint(color)
	);
}

function buildKick() {
	const boot = new Group();
	boot.add(
		skin(0, LAST, 0, 0xa8_66_36),
		skin(8.1, LAST, 0.022, 0x6e_3d_20),
		skin(3.3, 4.1, 0.045, 0x5c_33_1c),
		skin(0, 0.5, 0.05, 0xd2_9a_5c),
		fittings(),
		slab(-0.5, 1.18, -0.28, 0.13, 0x3a_2e_28),
		slab(-0.5, 0.08, -0.4, 0.19, 0x3a_2e_28)
	);
	// The dark inside of the shaft.
	const [bx, by, fx, , w] = RINGS[0];
	const inside = new Mesh(
		new CylinderGeometry(1, 1, 0.02, 40),
		paint(0x2a_18_10)
	);
	inside.scale.set((fx - bx) / 2, 1, w);
	inside.position.set((bx + fx) / 2, by - 0.05, 0);
	boot.add(inside);
	boot.rotation.z = 0.42;

	const kick = new Group();
	const outer = star(0.62, 0.08, 0xe2_5a_24);
	outer.position.set(1.12, 0.32, -0.36);
	const inner = star(0.44, 0.08, 0xf6_c8_44);
	inner.position.set(1.12, 0.32, -0.24);
	inner.rotation.z = 0.2;
	kick.add(boot, outer, inner);
	return kick;
}

export const kickYourself = {
	build: buildKick,
	fit: 0.9,
	pose: { x: 0.16, y: -0.32, z: 0 },
};
