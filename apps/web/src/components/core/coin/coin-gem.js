// The gems currency in 3D: a round brilliant cut, cyan, polished flat
// facets. coin-scene.js lights it and turns it with the coins.
import {
	BufferGeometry,
	Float32BufferAttribute,
	Group,
	Mesh,
	MeshPhysicalMaterial,
	Vector3,
} from "three";

/** Facets around the gem; it looks the same every 1/GEM_FACETS of a turn. */
export const GEM_FACETS = 16;

/** The stone's colour and glow. */
export const GEM = { color: 0x0c_b4_e0, emissive: 0x00_1a_26 };

/**
 * The gem's faceted body: rings of points around the upright axis, each
 * [radius, height, half-step offset], joined into flat facets. Offset rings
 * zig-zag into the star, kite and girdle facets of a round brilliant.
 */
const GEM_RINGS = [
	[0, 0.42, 0],
	[0.55, 0.42, 0],
	[0.8, 0.28, 1],
	[0.97, 0.09, 0],
	[1, 0.035, 1],
	[1, -0.025, 1],
	[0.52, -0.46, 0],
	[0, -0.96, 0],
];

/** The facets between two rings (a fan when one ring is a point). */
function gemBand(A, B, point) {
	const tris = [];
	for (let i = 0; i < GEM_FACETS; i += 1) {
		const a0 = point(A, i);
		const a1 = point(A, i + 1);
		const b0 = point(B, i);
		const b1 = point(B, i + 1);
		if (A[0] === 0) {
			tris.push([a0, b0, b1]);
		} else if (B[0] === 0) {
			tris.push([a0, a1, b0]);
		} else if (A[2] === B[2]) {
			tris.push([a0, a1, b1], [a0, b1, b0]);
		} else if (B[2] > A[2]) {
			tris.push([a0, a1, b0], [b0, a1, b1]);
		} else {
			tris.push([b0, b1, a1], [a0, b0, a1]);
		}
	}
	return tris;
}

function gemGeometry() {
	const step = (Math.PI * 2) / GEM_FACETS;
	const point = ([r, y, half], i) => {
		const a = (i + half * 0.5) * step;
		return new Vector3(Math.sin(a) * r, y, Math.cos(a) * r);
	};
	const tris = [];
	for (let k = 0; k < GEM_RINGS.length - 1; k += 1) {
		tris.push(...gemBand(GEM_RINGS[k], GEM_RINGS[k + 1], point));
	}
	// Face every facet outwards (the gem is convex around its middle).
	const centre = new Vector3(0, -0.1, 0);
	const positions = [];
	const ab = new Vector3();
	const ac = new Vector3();
	const mid = new Vector3();
	for (const [a, b, c] of tris) {
		ab.subVectors(b, a);
		ac.subVectors(c, a);
		mid.copy(a).add(b).add(c).divideScalar(3).sub(centre);
		const flip = ab.cross(ac).dot(mid) < 0;
		for (const p of flip ? [a, c, b] : [a, b, c]) {
			positions.push(p.x, p.y, p.z);
		}
	}
	const geo = new BufferGeometry();
	geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
	geo.computeVertexNormals();
	return geo;
}

/** The gem as a group, upright, centred (turn it with rotation.y). */
export function buildGem() {
	const stone = new Mesh(
		gemGeometry(),
		new MeshPhysicalMaterial({
			color: GEM.color,
			emissive: GEM.emissive,
			// A darker room in the stone: deep facets between the bright ones.
			// (it counts because CoinStage gives the stone its own envMap).
			envMapIntensity: 0.85,
			flatShading: true,
			metalness: 0.9,
			roughness: 0.06,
		})
	);
	stone.position.y = 0.21;
	stone.scale.setScalar(0.93);
	const gem = new Group();
	gem.add(stone);
	return gem;
}
