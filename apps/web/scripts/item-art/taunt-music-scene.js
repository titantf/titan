// Taunt Music for the Shred Alert (titan#5173): the guitar of the taunt in a
// paint of its own for every track. A No Name track has its number on a big
// guitar pick; a named song has a TF2 item beside the guitar that says which
// song it is; Brutal Legend, the game the taunt is from, keeps the guitar as
// it is in the game.
import { Group, Mesh, MeshStandardMaterial, SphereGeometry } from "three";
import { pack, put } from "./cash-piles-scene.js";
import { canvas2d, colorTexture } from "./item-art-stage.js";
import { guitar, pick, prop } from "./music-prop-parts.js";

const WHITE = "#f4efe2";
const BLACK = "#1d1a1c";

/** How the guitar leans: its neck to the upper right, or left (-1). */
const LEAN = 0.68;

function leaning(instrument, side, at = [-0.12, 0.1, 0]) {
	return put(
		instrument,
		[at[0] * side, at[1], at[2]],
		[-0.12, 0.3 * side, -LEAN * side]
	);
}

/** Number: the guitar's paint, and the paint of its flames and its pick. */
const NO_NAME = {
	1: ["#e7b53b", "#3b2a1a"],
	2: ["#7d4071", "#f4c95d"],
	3: ["#32a83a", "#f5f0dc"],
	4: ["#b8383b", "#fbf6ea"],
	5: ["#3f7fb5", "#ffd23f"],
	6: ["#cf7336", "#28394d"],
	7: ["#f06ba8", "#3b2140"],
	8: ["#51384a", "#f08a9b"],
	9: ["#d8bed8", "#7d4071"],
	10: ["#e9967a", "#803020"],
	11: ["#808000", "#e7dfa8"],
	12: ["#8fbf4a", "#2f4a1e"],
	13: ["#424f3b", "#b6d957"],
	14: ["#e6e6e6", "#b8383b"],
	16: ["#1c1a1a", "#f2f2f2"],
	17: ["#28394d", "#6fc7e8"],
	18: ["#bcddb3", "#2f7d6b"],
	19: ["#a57545", "#f2d9a8"],
	20: ["#ead9b5", "#cf7336"],
	21: ["#694d3a", "#e9967a"],
	22: ["#2f9e8f", "#1f3f4a"],
	23: ["#7e7e7e", "#e7b53b"],
	24: ["#803020", "#cfe3ea"],
	26: ["#5b3fa0", "#7be0c3"],
};

const LOOK = {
	fit: 0.88,
	pose: { x: 0, y: 0, z: 0 },
	shadows: true,
	shift: [0, -0.02],
};

function numbered(number, [body, flame]) {
	const side = Number(number) % 2 === 1 ? 1 : -1;
	return pack(async () => {
		const group = new Group();
		const plate = pick(number, flame, "ItemDisplay");
		plate.scale.setScalar(0.5);
		group.add(
			leaning(await guitar({ body, flame }), side),
			put(plate, [0.2 * side, -0.2, 0.16], [0, -0.16 * side, -0.1 * side])
		);
		return group;
	}, LOOK);
}

/** A song: its guitar paint and the TF2 item beside it (`tint` is its colour). */
const SONGS = {
	"all-star": {
		by: "demoman",
		half: true,
		item: "player/items/demo/bit_trippers_demo",
		paint: ["#f2c230", "#b8383b"],
		size: 0.58,
		tint: "#b8383b",
		turn: [0.25, -0.95, 0],
	},
	"dont-fear-the-reaper": {
		by: "spy",
		item: "workshop/player/items/spy/skullmask/skullmask",
		paint: ["#1c1a1a", "#d9d2bd"],
		size: 0.5,
		turn: [0.05, -0.4, 0],
	},
	explosion: {
		by: "demoman",
		item: "workshop/player/items/demo/sf14_explosive_mind/sf14_explosive_mind",
		paint: ["#cf4a20", "#ffd23f"],
		size: 0.55,
		turn: [0.1, -0.3, 0],
	},
	"f-zero": {
		by: "scout",
		item: "workshop/player/items/scout/hwn2015_death_racer_helmet/hwn2015_death_racer_helmet",
		paint: ["#2d4fa3", "#ffd23f"],
		size: 0.5,
		turn: [0.1, -0.6, 0],
	},
	"metal-fortress": {
		by: "heavy",
		item: "workshop/player/items/heavy/tw_heavybot_helmet/tw_heavybot_helmet",
		paint: ["#8d9196", "#e0682c"],
		size: 0.52,
		turn: [0.15, -0.5, 0],
	},
	"seven-nation-army": {
		by: "demoman",
		item: "workshop/player/items/all_class/sum23_full_metal_helmet/sum23_full_metal_helmet_demo",
		paint: ["#b8202a", "#f7f3ea"],
		size: 0.52,
		turn: [0.1, -0.6, 0],
	},
	skolldir: {
		by: "demoman",
		item: "workshop/player/items/demo/dec2014_viking_helmet/dec2014_viking_helmet",
		paint: ["#3f6f8f", "#e9e4d4"],
		size: 0.6,
		turn: [0.15, -0.35, 0],
	},
};

const song = ({ by, half, item, paint: [body, flame], size, tint, turn }) =>
	pack(async () => {
		const [instrument, thing] = await Promise.all([
			guitar({ body, flame }),
			prop(item, { by, half, paint: tint, size }),
		]);
		const group = new Group();
		group.add(leaning(instrument, 1), put(thing, [0.2, -0.22, 0.3], turn));
		return group;
	}, LOOK);

/** The yin-yang orb of Reimu Hakurei, 1 across, its sign to the front. */
function yinYangOrb() {
	const [canvas, c] = canvas2d(1024, 1024);
	const disc = (color, x, y, r, from = 0, to = Math.PI * 2) => {
		c.fillStyle = color;
		c.beginPath();
		c.arc(x, y, r, from, to);
		c.fill();
	};
	c.fillStyle = WHITE;
	c.fillRect(0, 0, 1024, 1024);
	c.fillStyle = BLACK;
	c.fillRect(512, 0, 512, 1024);
	disc(WHITE, 512, 270, 242);
	disc(BLACK, 512, 754, 242);
	disc(BLACK, 512, 270, 78);
	disc(WHITE, 512, 754, 78);
	const ball = new SphereGeometry(0.5, 64, 48);
	const at = ball.getAttribute("position");
	const uv = ball.getAttribute("uv");
	for (let i = 0; i < at.count; i += 1) {
		uv.setXY(i, at.getX(i) + 0.5, at.getY(i) + 0.5);
	}
	return new Mesh(
		ball,
		new MeshStandardMaterial({ map: colorTexture(canvas), roughness: 0.6 })
	);
}

/** Reimu Hakurei: her red bow on her yin-yang orb. */
const reimu = pack(async () => {
	const [instrument, bow] = await Promise.all([
		guitar({ body: "#d3202c", flame: "#fbf6ea" }),
		prop("player/items/medic/bowtie", {
			by: "medic",
			paint: "#d3202c",
			size: 0.46,
		}),
	]);
	const orb = yinYangOrb();
	orb.scale.setScalar(0.42);
	const group = new Group();
	group.add(
		leaning(instrument, 1),
		put(orb, [0.2, -0.27, 0.25], [0.1, -0.25, -0.3]),
		put(bow, [0.2, -0.06, 0.36], [0.15, -0.1, 0.06])
	);
	return group;
}, LOOK);

/** One picture per track: "taunt-music-no-name-1" and so on. */
export const tauntMusic = Object.fromEntries([
	...Object.entries(NO_NAME).map(([number, paint]) => [
		`taunt-music-no-name-${number}`,
		numbered(number, paint),
	]),
	...Object.entries(SONGS).map(([slug, look]) => [
		`taunt-music-${slug}`,
		song(look),
	]),
	[
		"taunt-music-brutal-legend",
		pack(async () => new Group().add(leaning(await guitar(), 1)), LOOK),
	],
	["taunt-music-reimu-hakurei", reimu],
]);
