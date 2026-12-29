// Ubercharge Music (titan#5173): TF2's own Medi Gun, which plays the track,
// with the thing in front of it that says which song it is: a TF2 item, or
// a simple shape where TF2 has none. The remix of the ÜberCharge sound has the
// Medi Gun alone.
import {
	CylinderGeometry,
	ExtrudeGeometry,
	Group,
	Mesh,
	MeshStandardMaterial,
	Shape,
	SphereGeometry,
	TorusGeometry,
} from "three";
import { cash, frozen, loadModel, pack, put } from "./cash-piles-scene.js";
import { mix, painted, prop, repaint, rgb, sized } from "./music-prop-parts.js";

const LOOK = {
	fit: 0.86,
	pose: { x: 0, y: 0, z: 0 },
	shadows: true,
	shift: [-0.06, 0],
};

const matte = (color) => new MeshStandardMaterial({ color, roughness: 0.6 });

/**
 * The Medi Gun's paint job: its dark grey parts in `body` and its red ones in
 * `trim`, as light or dark as they are in the game.
 */
const gunPaint = (body, trim) => (px, i) => {
	const [r, g, b] = px.subarray(i, i + 3);
	const isTrim = r > 40 && r > 1.6 * Math.max(g, b);
	const light = isTrim ? r / 105 : Math.max(r, g, b) / 48;
	mix(
		px,
		i,
		(isTrim ? trim : body).map((c) => c * Math.min(1.15, light)),
		1
	);
};

/** The Medi Gun, 1 long, its nozzle to the left and its long hose shorter. */
async function mediGun([body, trim]) {
	const group = frozen(await loadModel("weapons/c_models/c_medigun/c_medigun"));
	const paint = gunPaint(rgb(body), rgb(trim));
	for (const mesh of group.children) {
		mesh.geometry.rotateY(-Math.PI / 2);
		mesh.geometry.rotateZ(Math.PI / 2);
		mesh.material = repaint(mesh.material, paint);
	}
	sized(group, 1);
	for (const { geometry } of group.children) {
		const at = geometry.getAttribute("position");
		for (let i = 0; i < at.count; i += 1) {
			at.setX(i, Math.min(at.getX(i), 0.1 + (at.getX(i) - 0.1) * 0.35));
		}
	}
	return sized(group, 1);
}

/** The Medi Gun in `paint` behind `thing`, or alone. */
const picture = (
	paint,
	make,
	{ at = [0.2, -0.24, 0.45], turn = [0.1, -0.4, 0] } = {}
) =>
	pack(async () => {
		const [gun, thing] = await Promise.all([mediGun(paint), make?.()]);
		const group = new Group();
		group.add(
			put(gun, thing ? [-0.08, 0.14, 0] : [0, 0, 0], [0.2, -0.6, -0.2])
		);
		if (thing) {
			group.add(put(thing, at, turn));
		}
		return group;
	}, LOOK);

const ALL = "workshop/player/items/all_class";

/** A song: the Medi Gun's paint, who wears its TF2 item, the item and its size. */
const ITEMS = {
	bonkumiru: [
		["#2f9e9a", "#f06ba8"],
		"scout",
		"player/items/scout/bonk_helmet",
		0.56,
	],
	"brave-heart": [
		["#e0782c", "#3f7fb5"],
		"heavy",
		"workshop/player/items/heavy/sbox2014_war_goggles/sbox2014_war_goggles",
		0.58,
	],
	"brave-heart-tri": [
		["#3f7fb5", "#e7b53b"],
		"scout",
		"player/items/scout/scout_mtg",
		0.56,
	],
	"call-on-me": [
		["#8fd0e8", "#f06ba8"],
		"scout",
		`${ALL}/hiphunter_boots/hiphunter_boots_scout`,
		0.5,
		{ half: true },
	],
	"chau-chau": [
		["#a57545", "#fbf6ea"],
		"scout",
		"workshop/player/items/scout/hw2013_horrifying_hound_hood/hw2013_horrifying_hound_hood",
		0.55,
	],
	"dark-chest-of-wonder": [
		["#5b3fa0", "#e7b53b"],
		"demoman",
		"workshop/player/items/demo/robo_demo_chest/robo_demo_chest",
		0.55,
		{ turn: [0.15, 2.7, 0] },
	],
	"dark-matter": [
		["#3b2f63", "#7be0c3"],
		"demoman",
		`${ALL}/hw2013_intergalactic_intruder/hw2013_intergalactic_intruder_demo`,
		0.58,
		{ paint: "#7d86a8" },
	],
	"darude-sandstorm": [
		["#d6a95c", "#8a4a24"],
		"sniper",
		"player/items/sniper/desert_marauder",
		0.58,
	],
	"dream-a-dream": [
		["#2d3f7a", "#f4c95d"],
		"demoman",
		"workshop/player/items/demo/dec23_nightcap/dec23_nightcap",
		0.56,
	],
	"dream-an-uber": [
		["#c94f7c", "#f2d9a8"],
		"engineer",
		"player/items/engineer/teddy_roosebelt",
		0.56,
	],
	ducktales: [
		["#3f7fd0", "#e7b53b"],
		"medic",
		"workshop/player/items/medic/dec24_scrooge_mcdoc/dec24_scrooge_mcdoc",
		0.5,
		{ above: 0.67 },
	],
	"everything-will-freeze": [
		["#9fd8ee", "#2d4fa3"],
		"demoman",
		`${ALL}/dec25_snow_merc/dec25_snow_merc_demo`,
		0.6,
	],
	heyyeyaaeyaaaeyaeyaa: [
		["#e58fb8", "#e7b53b"],
		"pyro",
		"workshop/player/items/pyro/hw2013_golden_crisp_locks/hw2013_golden_crisp_locks",
		0.56,
	],
	"hymn-of-weekend": [
		["#e7b53b", "#2f9e8f"],
		"demoman",
		"player/items/demo/demo_fiesta_shades",
		0.55,
	],
	"jet-set-radio": [
		["#7fbf3a", "#e0682c"],
		"scout",
		"player/items/scout/boombox",
		0.56,
		{ turn: [0.1, 2.75, -0.8] },
	],
	"leeroy-jenkins": [
		["#8d9196", "#b8202a"],
		"heavy",
		"workshop/player/items/heavy/hw2013_heavy_robin/hw2013_heavy_robin",
		0.55,
	],
	"lol-internet": [
		["#4d6fb0", "#f2f2f2"],
		"engineer",
		`${ALL}/hwn2021_computron/hwn2021_computron_engineer`,
		0.55,
	],
	madeon: [
		["#7b4fc0", "#5fd0e0"],
		"scout",
		`${ALL}/sum21_ballooniphones/sum21_ballooniphones_scout`,
		0.58,
	],
	"metal-sonic": [
		["#c9ccd6", "#d3202c"],
		"scout",
		"workshop_partner/player/items/all_class/as_robot_chicken/as_robot_chicken_scout",
		0.6,
		{ paint: "#2f55c4", turn: [0.1, 0.9, 0] },
	],
	overwatch: [
		["#f1ece0", "#e7a53b"],
		"medic",
		"workshop/player/items/medic/sf14_purity_wings/sf14_purity_wings",
		1.35,
		{ at: [-0.02, 0.25, -0.35], turn: [0, 0, 0] },
	],
	"seven-nation-army": [
		["#4a4548", "#f7f3ea"],
		"medic",
		"player/items/medic/fwk_medic_stahlhelm",
		0.52,
	],
	"show-me-your-bba-sae": [
		["#e0457b", "#f2c230"],
		"engineer",
		"player/items/engineer/engy_earphones",
		0.52,
	],
	spacestar: [
		["#28394d", "#f2c230"],
		"pyro",
		"workshop/player/items/pyro/invasion_space_hamster_hammy/invasion_space_hamster_hammy",
		0.62,
	],
	"steins-gate-okarin": [
		["#5f7a4a", "#e0782c"],
		"medic",
		"player/items/medic/hwn_medic_hat",
		0.52,
	],
	"tf2-theme": [
		["#b8383b", "#ead9b5"],
		"medic",
		"player/items/medic/medic_helmet",
		0.55,
	],
	wubububub: [
		["#32a83a", "#1f1d1e"],
		"soldier",
		"workshop/player/items/soldier/dec19_public_speaker/dec19_public_speaker",
		0.58,
		{ above: 0.45 },
	],
};

const item = ([gun, by, path, size, { above, half, paint, ...place } = {}]) =>
	picture(gun, () => prop(path, { above, by, half, paint, size }), place);

/** A round blob with two big eyes, as in Puyo Puyo, on the floor of y = -0.2. */
function puyo(color, size) {
	const group = new Group();
	const body = new Mesh(new SphereGeometry(0.5, 64, 48), matte(color));
	const at = body.geometry.getAttribute("position");
	for (let i = 0; i < at.count; i += 1) {
		// Flat below, and pulled up to a soft tip.
		const y = at.getY(i);
		at.setY(i, y < 0 ? y * 0.72 : y * 0.9 + (y * 2) ** 8 * 0.06);
	}
	body.geometry.computeVertexNormals();
	group.add(body);
	for (const side of [-1, 1]) {
		const white = new Mesh(new SphereGeometry(0.17, 32, 24), matte("#fbf6ea"));
		white.position.set(side * 0.18, 0.08, 0.37);
		white.scale.set(0.95, 1.15, 0.6);
		const black = new Mesh(new SphereGeometry(0.085, 32, 24), matte("#1d1a1c"));
		black.position.set(side * 0.155, 0.07, 0.455);
		black.scale.set(1, 1.25, 0.5);
		group.add(white, black);
	}
	group.scale.setScalar(size);
	return group;
}

const puyos = (gun, big, small) =>
	picture(
		gun,
		() =>
			new Group().add(
				put(puyo(big, 0.46), [0, 0, 0], [0, 0, 0]),
				put(puyo(small, 0.3), [-0.33, -0.05, 0.16], [0, 0.25, 0])
			),
		{ turn: [0.12, -0.2, 0] }
	);

/** A gold ring, as in Sonic. */
const ring = () =>
	new Mesh(new TorusGeometry(0.21, 0.058, 32, 96), matte("#d99a1e"));

/** A five-point star, thick and round at its edges. */
function star(color, size) {
	const outline = new Shape();
	for (let i = 0; i < 10; i += 1) {
		const r = i % 2 ? 0.27 : 0.5;
		const a = Math.PI / 2 + (i * Math.PI) / 5;
		outline[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
	}
	const geometry = new ExtrudeGeometry(outline, {
		bevelEnabled: true,
		bevelSegments: 8,
		bevelSize: 0.06,
		bevelThickness: 0.08,
		depth: 0.08,
	});
	const body = new Mesh(geometry, matte(color));
	body.scale.setScalar(size);
	return body;
}

/** Mario's red cap (the Plumber's Cap) in front of a star. */
async function galaxy() {
	const cap = await prop(
		"workshop/player/items/engineer/spr17_plumbers_cap/spr17_plumbers_cap",
		{ above: 0.3, by: "engineer", size: 0.46 }
	);
	return new Group().add(
		put(star("#d99a1e", 0.42), [0.06, 0.1, -0.2], [0, 0.2, -0.2]),
		put(cap, [-0.06, -0.08, 0.08], [0.1, 0, 0])
	);
}

/** The brass pendulum of a clock, swung to one side. */
function pendulum() {
	const brass = matte("#c08520");
	const rod = new Mesh(new CylinderGeometry(0.014, 0.014, 0.52, 16), brass);
	rod.position.y = 0.24;
	const bob = new Mesh(new CylinderGeometry(0.16, 0.16, 0.05, 64), brass);
	bob.rotation.x = Math.PI / 2;
	const rim = new Mesh(new TorusGeometry(0.155, 0.028, 24, 64), brass);
	return new Group().add(rod, bob, rim);
}

/** The banana (the Second Banana). */
async function banana() {
	const group = frozen(await loadModel("weapons/c_models/c_banana/c_banana"));
	for (const mesh of group.children) {
		mesh.material = painted(mesh.material);
	}
	return sized(group, 0.56);
}

/** One picture per track: "uber-music-ducktales" and so on. */
export const uberMusic = Object.fromEntries(
	Object.entries({
		...Object.fromEntries(
			Object.entries(ITEMS).map(([slug, look]) => [slug, item(look)])
		),
		"here-comes-the-money": picture(
			["#3f8f4a", "#ead9b5"],
			() => cash("large", 0.34),
			{
				at: [0.2, -0.36, 0.45],
				turn: [0.35, -0.5, 0],
			}
		),
		"mario-kart-64": picture(["#d3363a", "#fbf6ea"], banana),
		pendulum: picture(["#7a2f3a", "#d9d2bd"], pendulum, {
			at: [0.22, -0.3, 0.45],
			turn: [0, -0.25, 0.35],
		}),
		"puyo-tetris-fever": puyos(["#f2c230", "#5b3fa0"], "#d3363a", "#4aa84a"),
		"puyo2-fever": puyos(["#6fbf5a", "#fbf6ea"], "#3f7fd0", "#e7b53b"),
		"sonic-3": picture(["#2d4fd0", "#d3202c"], ring, {
			turn: [0.05, -0.55, 0],
		}),
		"super-mario-galaxy": picture(["#4a3fa8", "#8fd0e8"], galaxy),
		"ubercharge-remix": picture(["#b8383b", "#f1ece0"]),
	}).map(([slug, look]) => [`uber-music-${slug}`, look])
);
