// The body of the titan.tf coins and the studio they are lit in.
//
// The body is one closed, solid piece: a thick reeded edge, a raised rim, a
// polished channel inside the rim, a bead, and the face (drawn on top by
// coin-scene.js) sitting almost level with the rim. The studio is a dark
// room with a few soft lights, so polished gold shows deep shadows next to
// bright highlights instead of one flat yellow.
import {
	BackSide,
	BoxGeometry,
	DoubleSide,
	Float32BufferAttribute,
	LatheGeometry,
	Mesh,
	MeshBasicMaterial,
	PlaneGeometry,
	PMREMGenerator,
	Scene,
	Vector2,
	Vector3,
} from "three";
import {
	mergeVertices,
	toCreasedNormals,
} from "three/addons/utils/BufferGeometryUtils.js";

/** Coin proportions (radius 1). */
export const COIN = {
	/** Where the bead ends and the channel begins. */
	beadR: 0.76,
	/** How far the channel's floor sits below the rim. */
	channelDrop: 0.05,
	/** How dark the channel's floor is struck (1 is plain gold). */
	channelTone: 0.02,
	/** How far the face sits below the rim. */
	faceDrop: 0.016,
	/** Radius of the face (the disc that carries the mark). */
	faceR: 0.725,
	/** Half the coin's thickness: the edge is 17% of the coin's width. */
	half: 0.17,
	/** Ridges around the edge, and how deep they are cut. */
	reedDepth: 0.012,
	reeds: 96,
	/** Where the channel ends and the rim begins. */
	rimR: 0.875,
};

/** Height of the face above the coin's middle. */
export const FACE_Y = COIN.half - COIN.faceDrop;

const SEGMENTS = COIN.reeds * 4;
/** Folds sharper than this stay crisp; softer ones are rounded. */
const CREASE = 0.7;

/** The solid body, upright (faces towards +Y and -Y). */
export function bodyGeometry() {
	const h = COIN.half;
	const channel = h - COIN.channelDrop;
	// Half profile from the face edge over the bead, the channel and the rim
	// down the edge to the middle; the other half mirrors it.
	const top = [
		[COIN.faceR, FACE_Y],
		[COIN.faceR + 0.008, FACE_Y + 0.011],
		[COIN.beadR - 0.01, FACE_Y + 0.011],
		[COIN.beadR, channel],
		[COIN.rimR - 0.012, channel],
		[COIN.rimR, h],
		[0.95, h],
		[0.975, h - 0.007],
		[0.992, h - 0.022],
		[1, h - 0.045],
		[1, h - 0.07],
		[1, 0],
	];
	// Bottom to top, so the surface faces outwards.
	const profile = [
		...top.map(([r, y]) => new Vector2(r, -y)),
		...top
			.slice(0, -1)
			.reverse()
			.map(([r, y]) => new Vector2(r, y)),
	];
	const geo = new LatheGeometry(profile, SEGMENTS);
	// Reeding: ridges cut into the edge band, between the two rim lips.
	const pos = geo.getAttribute("position");
	const v = new Vector3();
	for (let i = 0; i < pos.count; i += 1) {
		v.fromBufferAttribute(pos, i);
		const r = Math.hypot(v.x, v.z);
		if (r > 0.999 && Math.abs(v.y) < h - 0.06) {
			const phi = Math.atan2(v.x, v.z);
			const groove = 0.5 - 0.5 * Math.cos(phi * COIN.reeds);
			const k = (r - COIN.reedDepth * groove ** 2) / r;
			pos.setXYZ(i, v.x * k, v.y, v.z * k);
		}
	}
	// The channel's floor is struck dark, like the mark.
	const tone = new Float32Array(pos.count * 3).fill(1);
	for (let i = 0; i < pos.count; i += 1) {
		v.fromBufferAttribute(pos, i);
		const r = Math.hypot(v.x, v.z);
		if (r > COIN.beadR - 0.001 && r < COIN.rimR - 0.011) {
			tone.fill(COIN.channelTone, i * 3, i * 3 + 3);
		}
	}
	geo.setAttribute("color", new Float32BufferAttribute(tone, 3));
	geo.deleteAttribute("normal");
	geo.deleteAttribute("uv");
	return toCreasedNormals(mergeVertices(geo, 1e-5), CREASE);
}

/** A flat light in the studio: `w` by `h`, facing the coin from `at`. */
function softbox(w, h, color, power, at) {
	const material = new MeshBasicMaterial({ color, side: DoubleSide });
	material.color.multiplyScalar(power);
	const box = new Mesh(new PlaneGeometry(w, h), material);
	box.position.set(at[0], at[1], at[2]);
	box.lookAt(0, 0, 0);
	return box;
}

/**
 * The coins' studio as an environment map: a dark room, a large warm key
 * light to the left of the camera, a softer one behind it, a bright strip
 * on each side, two kickers behind the coin that light its edge, a top
 * light and a low warm bounce.
 */
export function studioEnvironment(renderer) {
	const scene = new Scene();
	const lights = [
		softbox(9, 3, 0xff_ee_d2, 3, [-7, 2.6, 7]),
		softbox(9, 3, 0xff_ee_d2, 2, [-7, -0.4, 7]),
		softbox(9, 3, 0xff_ee_d2, 1.1, [-7, -3.4, 7]),
		softbox(7, 7, 0xff_d9_a0, 0.6, [5, 1.5, 9]),
		softbox(8, 5, 0xff_e2_b0, 1.5, [-1, -3, 10]),
		softbox(1.8, 11, 0xff_f4_e4, 3.4, [8.5, 1, 2.5]),
		softbox(2, 10, 0xff_f0_e0, 3, [-9, 0, 1]),
		softbox(4, 12, 0xff_ea_c8, 3, [9, 0, -6]),
		softbox(4, 12, 0xff_ea_c8, 2.2, [-9, 0, -6]),
		softbox(11, 2, 0xff_e4_b4, 2.5, [0, 9, 1]),
		softbox(7, 2.5, 0xff_b8_5c, 1, [2, -8, 5]),
	];
	const room = new Mesh(
		new BoxGeometry(24, 24, 24),
		new MeshBasicMaterial({ color: 0x20_1a_10, side: BackSide })
	);
	scene.add(room, ...lights);
	const pmrem = new PMREMGenerator(renderer);
	const { texture } = pmrem.fromScene(scene, 0.02);
	pmrem.dispose();
	for (const mesh of [room, ...lights]) {
		mesh.geometry.dispose();
		mesh.material.dispose();
	}
	return texture;
}
