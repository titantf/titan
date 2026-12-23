// The Grave Surprise (titan#1252): an old grave that is not done yet. The
// stone of the Gravestone Message items (gravestone-scene.js) with a bone
// skull whose eyes glow green, and a rotten hand reaching out of the earth.
import { Group, MeshStandardMaterial } from "three";
import { stone } from "./gravestone-scene.js";
import { ball, paint, rod, skull } from "./text-prop-parts.js";

/** The stone's front, where the skull sits. */
const FRONT = 0.38;

/** Each finger as knuckle, joint and tip, in the picture plane. */
const FINGERS = [
	[
		[-0.17, 0.62],
		[-0.33, 0.8],
		[-0.31, 0.99],
	],
	[
		[-0.06, 0.68],
		[-0.12, 0.93],
		[-0.05, 1.12],
	],
	[
		[0.06, 0.68],
		[0.1, 0.92],
		[0.17, 1.1],
	],
	[
		[0.17, 0.61],
		[0.28, 0.79],
		[0.37, 0.93],
	],
	[
		[-0.17, 0.42],
		[-0.36, 0.5],
		[-0.44, 0.65],
	],
];

/** A zombie's hand with a torn sleeve, its wrist in the ground at y = 0. */
function hand() {
	const g = new Group();
	const skin = paint("#8fa35c", 41, { dark: 0.3, light: 0.24, specks: 120 });
	const nail = paint("#4b4a2c", 42, {});
	const sleeve = paint("#7c3a32", 43, { dark: 0.34, specks: 80 });
	g.add(
		rod(0.17, sleeve, [0.04, -0.3], [0.02, 0.14]),
		rod(0.11, skin, [0.02, 0], [0, 0.42]),
		ball(0.23, skin, 0, 0.5, 0, 0.6)
	);
	for (const [knuckle, joint, tip] of FINGERS) {
		g.add(
			rod(0.07, skin, knuckle, joint),
			ball(0.076, skin, ...joint, 0),
			rod(0.06, skin, joint, tip),
			ball(0.062, skin, ...tip, 0),
			ball(0.04, nail, tip[0], tip[1] + 0.02, 0.045, 0.5)
		);
	}
	return g;
}

export const graveSurprise = {
	build: () => {
		const g = stone({
			material: paint("#858c80", 40, { dark: 0.36, light: 0.24, specks: 240 }),
			seed: 6,
			top: "round",
		});
		const head = skull(0.46, paint("#e6d9bd", 15, { dark: 0.24 }));
		head.position.set(-0.08, 1.16, FRONT);
		const glow = new MeshStandardMaterial({
			color: 0x9d_f0_4a,
			emissive: 0x7a_dc_2a,
			emissiveIntensity: 1,
		});
		for (const side of [-1, 1]) {
			head.add(ball(0.13, glow, side * 0.42, -0.02, 0.5, 0.5));
		}
		const reach = hand();
		reach.position.set(0.5, -0.1, 0.72);
		reach.rotation.z = -0.16;
		g.add(head, reach);
		return g;
	},
	fit: 0.94,
	pose: { x: 0.06, y: -0.2, z: -0.02 },
};
