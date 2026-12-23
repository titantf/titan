// The props of the Hud Title and the join, team and leave messages
// (titan#1497; see text-prop-scenes.js):
//
//   hud-title      a brass plate on a wooden plaque, a crosshair on top
//   join-message   a saloon sign on chains, a green arrow pointing in
//   team-message   a banner on a pole, half RED and half BLU
//   leave-message  a packed leather suitcase
import {
	BoxGeometry,
	CylinderGeometry,
	Group,
	Mesh,
	Path,
	TorusGeometry,
} from "three";
import {
	BLU,
	ball,
	brass,
	CREAM,
	chain,
	frame,
	paint,
	polygon,
	put,
	RED,
	rod,
	roundedRect,
	steel,
	wood,
	wordFace,
} from "./text-prop-parts.js";

export const hudTitle = {
	build: () => {
		const g = new Group();
		const gold = brass();
		const oak = wood("#8a5a30", 51, { planks: 0 });
		g.add(
			put(roundedRect(2.3, 1.12, 0.14), 0.2, 0.05, oak),
			frame(
				roundedRect(2.1, 0.92, 0.08),
				roundedRect(1.94, 0.76, 0.05, 0, 0, new Path()),
				0.08,
				0.025,
				gold
			),
			wordFace(roundedRect(1.98, 0.8, 0.05), 0.2)
		);
		g.children[1].position.z = 0.19;
		for (const x of [-1.05, 1.05]) {
			for (const y of [-0.46, 0.46]) {
				g.add(ball(0.05, gold, x, y, 0.21, 0.6));
			}
		}
		// The crosshair disc behind the top edge.
		const target = new Group();
		const rings = [
			[0.46, RED, 0.12],
			[0.33, CREAM, 0.15],
			[0.2, RED, 0.18],
			[0.08, CREAM, 0.21],
		];
		for (const [r, colour, depth] of rings) {
			const disc = new Mesh(
				new CylinderGeometry(r, r, depth, 48),
				paint(colour, 53, { dark: 0.18 })
			);
			disc.rotation.x = Math.PI / 2;
			disc.position.z = depth / 2;
			target.add(disc);
		}
		const iron = paint("#3a3634", 54, {});
		for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
			const tick = new Mesh(new BoxGeometry(0.22, 0.055, 0.1), iron);
			tick.position.set(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.14);
			tick.rotation.z = a;
			target.add(tick);
		}
		target.position.set(0, 0.76, -0.06);
		g.add(target);
		return g;
	},
	face: { h: 0.66, w: 1.8, x: 0, y: 0, z: 0.22 },
	fit: 0.95,
	pose: { x: 0.08, y: -0.2, z: 0.03 },
};

/** A fat arrow pointing right. */
function arrow() {
	return polygon([
		[-0.5, -0.13],
		[0.08, -0.13],
		[0.08, -0.32],
		[0.52, 0],
		[0.08, 0.32],
		[0.08, 0.13],
		[-0.5, 0.13],
	]);
}

export const joinMessage = {
	build: () => {
		const g = new Group();
		const iron = steel();
		const pine = wood("#a8713a", 61, { planks: 4 });
		g.add(
			rod(0.055, iron, [-1.2, 1.12], [1.2, 1.12], 0.08),
			ball(0.09, iron, -1.2, 1.12, 0.08),
			ball(0.09, iron, 1.2, 1.12, 0.08),
			chain(iron, -0.82, 0.7, 0.4, 4, 0.08),
			chain(iron, 0.82, 0.7, 0.4, 4, 0.08),
			put(roundedRect(2.24, 1.36, 0.07), 0.16, 0.045, pine),
			frame(
				roundedRect(2.02, 1.14, 0.06),
				roundedRect(1.88, 1, 0.04, 0, 0, new Path()),
				0.05,
				0.015,
				paint(CREAM, 62, {})
			),
			wordFace(roundedRect(1.9, 1.02, 0.04), 0.16)
		);
		g.children[6].position.z = 0.15;
		const go = put(
			arrow(),
			0.14,
			0.04,
			paint("#6d9b3a", 63, { dark: 0.24, light: 0.24 }),
			0.62,
			-0.72,
			0.2
		);
		go.scale.setScalar(1.15);
		g.add(go);
		return g;
	},
	face: { h: 0.86, w: 1.76, x: 0, y: 0.05, z: 0.19 },
	fit: 0.95,
	pose: { x: 0.05, y: 0.2, z: -0.02 },
};

export const teamMessage = {
	build: () => {
		const g = new Group();
		const gold = brass();
		const pole = wood("#7a4e2a", 71);
		const [w, top, low, tip] = [1.06, 0.86, -0.72, -1.04];
		const red = polygon([
			[-w, top],
			[0, top],
			[0, low],
			[-w / 2, tip],
			[-w, low],
		]);
		const blue = polygon([
			[0, top],
			[w, top],
			[w, low],
			[w / 2, tip],
			[0, low],
		]);
		g.add(
			rod(0.065, pole, [-1.26, 0.92], [1.26, 0.92], 0.05),
			ball(0.12, gold, -1.28, 0.92, 0.05),
			ball(0.12, gold, 1.28, 0.92, 0.05),
			put(red, 0.1, 0.025, paint(RED, 72, { dark: 0.3, light: 0.2 })),
			put(blue, 0.1, 0.025, paint(BLU, 73, { dark: 0.3, light: 0.2 }))
		);
		for (const x of [-0.8, -0.28, 0.28, 0.8]) {
			const loop = new Mesh(
				new BoxGeometry(0.2, 0.22, 0.2),
				paint(CREAM, 74, {})
			);
			loop.position.set(x, 0.92, 0.05);
			g.add(loop);
		}
		const ring = frame(
			roundedRect(1.86, 1.12, 0.08, 0, 0.06),
			roundedRect(1.74, 1, 0.05, 0, 0.06, new Path()),
			0.05,
			0.015,
			gold
		);
		ring.position.z = 0.09;
		g.add(ring, wordFace(roundedRect(1.76, 1.02, 0.05, 0, 0.06), 0.1));
		return g;
	},
	face: { h: 0.88, w: 1.62, x: 0, y: 0.06, z: 0.13 },
	fit: 0.95,
	pose: { x: 0.04, y: -0.2, z: 0.03 },
};

export const leaveMessage = {
	build: () => {
		const g = new Group();
		const hide = paint("#93592f", 81, { dark: 0.34, light: 0.26 });
		const strap = paint("#5a331b", 82, { dark: 0.24 });
		const gold = brass();
		const body = put(
			roundedRect(2.24, 1.5, 0.16),
			0.56,
			0.08,
			hide,
			0,
			0,
			-0.4
		);
		const seam = put(
			roundedRect(2.29, 1.55, 0.18),
			0.05,
			0.02,
			strap,
			0,
			0,
			-0.14
		);
		const grip = new Mesh(
			new TorusGeometry(0.26, 0.06, 16, 40, Math.PI),
			strap
		);
		grip.position.set(0, 0.76, -0.12);
		g.add(body, seam, grip);
		for (const x of [-0.26, 0.26]) {
			g.add(ball(0.09, gold, x, 0.78, -0.12));
		}
		// Leather corners with a rivet each, and two brass locks.
		for (const sx of [-1, 1]) {
			for (const sy of [-1, 1]) {
				const corner = put(
					roundedRect(0.34, 0.34, 0.1),
					0.05,
					0.02,
					strap,
					sx * 0.96,
					sy * 0.59,
					0.14
				);
				g.add(corner, ball(0.045, gold, sx * 0.98, sy * 0.61, 0.2, 0.6));
			}
			g.add(
				put(roundedRect(0.2, 0.2, 0.03), 0.07, 0.02, gold, sx * 0.6, 0.66, 0.14)
			);
		}
		const ring = frame(
			roundedRect(1.86, 1.06, 0.07, 0, -0.06),
			roundedRect(1.74, 0.94, 0.05, 0, -0.06, new Path()),
			0.06,
			0.018,
			paint(CREAM, 83, {})
		);
		ring.position.z = 0.15;
		g.add(ring, wordFace(roundedRect(1.76, 0.96, 0.05, 0, -0.06), 0.165));
		return g;
	},
	face: { h: 0.82, w: 1.62, x: 0, y: -0.06, z: 0.19 },
	fit: 0.95,
	pose: { x: 0.1, y: 0.2, z: -0.03 },
};
