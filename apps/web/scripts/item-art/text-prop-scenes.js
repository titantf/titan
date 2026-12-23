// The props of the other text items (titan#1497), each a thing you can name
// at tile size, with a dark face for the item's words
// (components/items/text-prop-art.tsx prints them; the stones are in
// gravestone-scene.js, the title and the messages in message-prop-scenes.js):
//
//   death-card     the calling card the player who got you reads: a skull on
//                  a RED card, the BLU one behind it
//   spectator-tag  a small old television
//   dead-tag       a coffin lid with a nameplate
//   divider        a printer's wooden type block
//   chat-bubble    TF2's red callout as a solid sign
import {
	CylinderGeometry,
	Group,
	Mesh,
	MeshStandardMaterial,
	Path,
	Shape,
} from "three";
import {
	BLU,
	ball,
	brass,
	CREAM,
	frame,
	paint,
	put,
	RED,
	rod,
	roundedRect,
	skull,
	steel,
	wood,
	wordFace,
} from "./text-prop-parts.js";

/** One card: cream stock, a coloured panel with a skull, a dark word face. */
function card(colour, seed) {
	const g = new Group();
	g.add(
		put(
			roundedRect(2.04, 1.86, 0.16),
			0.1,
			0.035,
			paint(CREAM, seed, { dark: 0.14 })
		),
		put(
			roundedRect(1.86, 1.68, 0.1),
			0.03,
			0.01,
			paint(colour, seed + 1, { dark: 0.24, light: 0.2 }),
			0,
			0,
			0.09
		)
	);
	return g;
}

export const deathCard = {
	build: () => {
		const g = new Group();
		const back = card(BLU, 41);
		back.rotation.z = -0.17;
		back.position.set(0.1, 0.07, -0.14);
		const front = card(RED, 43);
		const cream = paint(CREAM, 45, { dark: 0.16 });
		const head = skull(0.3, cream);
		head.position.set(0, 0.68, 0.12);
		front.add(
			frame(
				roundedRect(1.76, 1.24, 0.08, 0, -0.17),
				roundedRect(1.66, 1.14, 0.06, 0, -0.17, new Path()),
				0.04,
				0.012,
				cream
			),
			head
		);
		front.children[2].position.z = 0.11;
		front.add(wordFace(roundedRect(1.68, 1.16, 0.06, 0, -0.17), 0.115));
		// A bar of the card's old back pattern each side of the skull.
		for (const side of [-1, 1]) {
			front.add(
				put(
					roundedRect(0.44, 0.05, 0.02),
					0.03,
					0.008,
					cream,
					side * 0.62,
					0.66,
					0.11
				),
				put(
					roundedRect(0.3, 0.05, 0.02),
					0.03,
					0.008,
					cream,
					side * 0.55,
					0.55,
					0.11
				)
			);
		}
		g.add(back, front);
		return g;
	},
	face: { h: 0.9, w: 1.54, x: 0, y: -0.24, z: 0.14 },
	fit: 0.95,
	pose: { x: -0.08, y: 0.16, z: 0.06 },
};

export const spectatorTag = {
	build: () => {
		const g = new Group();
		const shell = wood("#8b5a34", 91);
		const dark = paint("#37302b", 92, {});
		const gold = brass();
		g.add(
			put(roundedRect(2.1, 1.46, 0.2), 0.62, 0.08, shell, 0, 0, -0.5),
			put(
				roundedRect(1.92, 1.28, 0.16),
				0.05,
				0.02,
				paint("#c9b48a", 93, {}),
				0,
				0,
				0.1
			)
		);
		const ring = frame(
			roundedRect(1.5, 1.12, 0.24, -0.16),
			roundedRect(1.34, 0.96, 0.2, -0.16, 0, new Path()),
			0.09,
			0.03,
			dark
		);
		ring.position.z = 0.13;
		g.add(ring, wordFace(roundedRect(1.38, 1, 0.2, -0.16), 0.15, "#24323a"));
		for (const y of [0.36, 0.06]) {
			const dial = new Mesh(new CylinderGeometry(0.11, 0.12, 0.1, 28), gold);
			dial.rotation.x = Math.PI / 2;
			dial.position.set(0.77, y, 0.19);
			g.add(dial);
		}
		for (let i = 0; i < 4; i += 1) {
			g.add(
				put(
					roundedRect(0.24, 0.04, 0.015),
					0.03,
					0.008,
					dark,
					0.77,
					-0.2 - i * 0.09,
					0.14
				)
			);
		}
		const metal = steel();
		g.add(
			rod(0.026, metal, [-0.06, 0.74], [-0.56, 1.34], -0.2),
			rod(0.026, metal, [0.06, 0.74], [0.5, 1.28], -0.2),
			ball(0.06, metal, -0.56, 1.34, -0.2),
			ball(0.06, metal, 0.5, 1.28, -0.2),
			ball(0.16, dark, 0, 0.72, -0.2),
			rod(0.06, shell, [-0.7, -0.7], [-0.82, -0.94], -0.16),
			rod(0.06, shell, [0.7, -0.7], [0.82, -0.94], -0.16)
		);
		return g;
	},
	face: { h: 0.66, w: 1.2, x: -0.16, y: 0, z: 0.17 },
	fit: 0.95,
	pose: { x: 0.08, y: -0.22, z: 0.02 },
};

/** A coffin on its side, its head to the left. */
function coffinShape(d = 0, path = new Shape()) {
	const pts = [
		[-1.16 + d, 0.36 - d * 0.6],
		[-0.56, 0.66 - d],
		[1.18 - d, 0.4 - d],
		[1.18 - d, -0.4 + d],
		[-0.56, -0.66 + d],
		[-1.16 + d, -0.36 + d * 0.6],
	];
	path.moveTo(pts[0][0], pts[0][1]);
	for (const [x, y] of pts.slice(1)) {
		path.lineTo(x, y);
	}
	path.closePath();
	return path;
}

export const deadTag = {
	build: () => {
		const g = new Group();
		const gold = brass();
		const walnut = wood("#6f4526", 101);
		g.add(
			put(coffinShape(), 0.4, 0.05, wood("#54331d", 102), 0, 0, -0.38),
			put(coffinShape(-0.05), 0.12, 0.04, walnut, 0, 0, 0)
		);
		const trim = frame(
			coffinShape(0.06),
			coffinShape(0.12, new Path()),
			0.04,
			0.01,
			gold
		);
		trim.position.z = 0.1;
		const ring = frame(
			roundedRect(1.5, 0.66, 0.06, 0.24),
			roundedRect(1.38, 0.54, 0.04, 0.24, 0, new Path()),
			0.06,
			0.02,
			gold
		);
		ring.position.z = 0.11;
		const head = skull(0.25, paint("#e6d9bd", 103, { dark: 0.2 }));
		head.position.set(-0.8, 0, 0.12);
		g.add(
			trim,
			ring,
			wordFace(roundedRect(1.42, 0.58, 0.04, 0.24), 0.125),
			head
		);
		return g;
	},
	face: { h: 0.46, w: 1.3, x: 0.24, y: 0, z: 0.15 },
	fit: 0.96,
	pose: { x: -0.24, y: 0.14, z: 0.26 },
};

export const divider = {
	build: () => {
		const g = new Group();
		const maple = wood("#b98249", 111);
		g.add(
			put(roundedRect(2, 1.5, 0.06), 0.9, 0.06, maple, 0, 0, -0.9),
			put(
				roundedRect(1.84, 1.34, 0.06),
				0.08,
				0.03,
				paint(CREAM, 112, { dark: 0.2 }),
				0,
				0,
				-0.02
			),
			wordFace(roundedRect(1.66, 1.16, 0.05), 0.045)
		);
		return g;
	},
	face: { h: 0.96, w: 1.44, x: 0, y: 0, z: 0.065 },
	fit: 0.9,
	pose: { x: 0.34, y: -0.42, z: 0.04 },
};

/** TF2's callout: a rounded box with its pointer below. */
function callout(d, path = new Shape()) {
	const [w, t, b, r] = [1.12 - d, 0.8 - d, -0.52 + d, 0.22 - d * 0.6];
	path.moveTo(-w + r, t);
	path.lineTo(w - r, t);
	path.quadraticCurveTo(w, t, w, t - r);
	path.lineTo(w, b + r);
	path.quadraticCurveTo(w, b, w - r, b);
	path.lineTo(0.2 - d * 0.4, b);
	path.lineTo(-0.12, b - 0.46 + d * 1.2);
	path.lineTo(-0.24 + d * 0.3, b);
	path.lineTo(-w + r, b);
	path.quadraticCurveTo(-w, b, -w, b + r);
	path.lineTo(-w, t - r);
	path.quadraticCurveTo(-w, t, -w + r, t);
	return path;
}

export const chatBubble = {
	build: () => {
		const g = new Group();
		const red = paint("#a3242a", 121, { dark: 0.2, light: 0.12 });
		g.add(put(callout(0), 0.2, 0.05, red));
		const ring = frame(
			callout(0.02),
			callout(0.12, new Path()),
			0.08,
			0.025,
			new MeshStandardMaterial({ color: 0xf3_e6_c4, roughness: 0.8 })
		);
		ring.position.z = 0.16;
		g.add(ring);
		return g;
	},
	face: { h: 0.96, w: 1.86, x: 0, y: 0.14, z: 0.21 },
	fit: 0.93,
	pose: { x: 0.04, y: -0.18, z: 0.02 },
};
