// Taunt Music for Disco Fever (titan#5173): the Spy caught in four moments of
// the taunt under a mirror ball (Pyro's Discovision), in a suit and a hat of
// its own for each track.
import {
	AnimationMixer,
	CylinderGeometry,
	Group,
	Mesh,
	MeshStandardMaterial,
} from "three";
import { pack, put } from "./cash-piles-scene.js";
import {
	loadAsset,
	mix,
	prop,
	repaint,
	rgb,
	worn,
} from "./music-prop-parts.js";

/** The red cloth of his suit in `to`, with its folds. */
const suitPaint = (to) => (px, i) => {
	const [r, g, b] = px.subarray(i, i + 3);
	const isRed = Math.min(1, Math.max(0, (r - Math.max(g, b) * 1.12) / 14));
	const light = (r * 0.5 + g * 0.3 + b * 0.2) / 92;
	mix(
		px,
		i,
		to.map((c) => c * Math.min(1.2, light)),
		isRed
	);
};

/** The Spy `at` seconds into the taunt, as tall as in the game (metres). */
async function dancer({ at, hat, suit, wears }) {
	const [{ scene }, clip] = await Promise.all([
		loadAsset("classes/spy"),
		loadAsset("anims/spy/disco_fever"),
	]);
	const spare = [];
	scene.traverse((part) => {
		// Choice 0 is what a class wears without an item.
		if (Number(part.userData.choice ?? 0) > 0) {
			spare.push(part);
		}
		if (part.isMesh && part.material.name.endsWith("spy_red")) {
			part.material = repaint(part.material, suitPaint(rgb(suit)));
		}
	});
	for (const part of spare) {
		part.removeFromParent();
	}
	const mixer = new AnimationMixer(scene);
	mixer.clipAction(clip.animations[0]).play();
	mixer.setTime(at);
	const group = new Group();
	group.add(scene);
	if (wears) {
		group.add(await worn(wears, scene, hat));
	}
	return group;
}

/** A mirror ball on a short wire. */
async function mirrorBall() {
	const ball = await prop(
		"workshop/player/items/pyro/dec19_discovision/dec19_discovision",
		{ by: "pyro", half: true, paint: "#c9ccd6", size: 0.74 }
	);
	const wire = new Mesh(
		new CylinderGeometry(0.014, 0.014, 0.2),
		new MeshStandardMaterial({ color: "#4a4540", roughness: 0.6 })
	);
	wire.position.y = 0.46;
	return ball.add(wire);
}

const ALL_CLASS = "player/items/all_class";

/** Seconds into the taunt, the suit, the hat (in `hat` paint) and where the ball hangs. */
const TRACKS = {
	"aurea-carmina": {
		at: 6.45,
		ball: [0.6, 1.62, -0.3],
		hat: "#7d4071",
		suit: "#d9a826",
		wears: `workshop/${ALL_CLASS}/hwn2016_class_crown/hwn2016_class_crown_spy`,
	},
	"smooth-fever": {
		at: 1.2,
		ball: [0.6, 1.62, -0.3],
		hat: "#e7b53b",
		suit: "#6a3f8f",
		wears: `workshop/${ALL_CLASS}/dec24_battle_music/dec24_battle_music_spy`,
	},
	"stayin-alive": {
		at: 5.07,
		ball: [-0.62, 1.66, -0.3],
		suit: "#f1ece0",
	},
	"who-like-to-party": {
		at: 5.53,
		ball: [0.6, 1.62, -0.3],
		hat: "#e0457b",
		suit: "#2f8f9d",
		wears: `${ALL_CLASS}/bdayhat_spy`,
	},
};

/** One picture per track: "taunt-music-stayin-alive" and so on. */
export const discoMusic = Object.fromEntries(
	Object.entries(TRACKS).map(([slug, { ball, ...look }]) => [
		`taunt-music-${slug}`,
		pack(
			async () => {
				const [spy, mirror] = await Promise.all([dancer(look), mirrorBall()]);
				const group = new Group();
				group.add(spy, put(mirror, ball, [0, 0.4, 0]));
				return group;
			},
			{ fit: 0.92, pose: { x: 0.05, y: 0, z: 0 }, shadows: true }
		),
	])
);
