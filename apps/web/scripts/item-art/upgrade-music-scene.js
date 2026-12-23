// Upgrade Station Music: The Lost Tune (titan#1448), all from TF2's own models
// as titan.tf serves them (tools/tf-assets): the Scout's Boston Boom-Bringer
// standing on the Engineer's toolbox, so music and upgrades read at a glance.
// The boombox loses the straps the Scout wears it by, the toolbox the handle
// the boombox stands on.
import { Box3, Group, Matrix4, Vector3 } from "three";
import { baked, loadModel, put, settle } from "./cash-piles-scene.js";

/**
 * The boombox hangs askew on the Scout's back: the directions its speakers
 * and its handle point in the model, measured from its largest flat sides.
 */
const FRONT = new Vector3(-0.2683, -0.96, 0.08);
const TOP = new Vector3(-0.6986, 0.1276, -0.704);

/** The turn that stands the boombox up, speakers forward. */
function upright() {
	const z = FRONT.clone().normalize();
	const x = TOP.clone().cross(z).normalize();
	return new Matrix4().makeBasis(x, z.clone().cross(x), z).invert();
}

/** The loose pieces of a mesh, each as its triangle corners and its box. */
function pieces(geo) {
	const at = geo.getAttribute("position");
	const index = geo.index.array;
	const parent = new Map();
	const root = (k) => {
		let r = k;
		while (parent.get(r) !== r) {
			r = parent.get(r);
		}
		parent.set(k, r);
		return r;
	};
	// Corners at the same spot belong together, also across a texture seam.
	const key = (i) =>
		[at.getX(i), at.getY(i), at.getZ(i)].map((n) => n.toFixed(4)).join();
	for (let i = 0; i < at.count; i += 1) {
		parent.set(key(i), key(i));
	}
	for (let i = 0; i < index.length; i += 3) {
		parent.set(root(key(index[i])), root(key(index[i + 1])));
		parent.set(root(key(index[i + 1])), root(key(index[i + 2])));
	}
	const found = new Map();
	const v = new Vector3();
	for (const i of index) {
		const r = root(key(i));
		const piece = found.get(r) ?? { box: new Box3(), corners: [] };
		found.set(r, piece);
		piece.corners.push(i);
		piece.box.expandByPoint(v.fromBufferAttribute(at, i));
	}
	return [...found.values()];
}

/** Leaves only the pieces of `group` whose box passes `keep`. */
function strip(group, keep) {
	for (const mesh of group.children) {
		mesh.geometry.setIndex(
			pieces(mesh.geometry)
				.filter(({ box }) => keep(box))
				.flatMap(({ corners }) => corners)
		);
		// Drops the corners nothing uses any more, or they still count as size.
		mesh.geometry = mesh.geometry.toNonIndexed();
	}
}

/** The boombox, 1 wide. The straps are the only pieces deeper than the case. */
async function boombox() {
	// Settled twice: the first time still measures the box from the file, which
	// is not the size of a skinned model.
	const box = settle(
		baked(await loadModel("player/items/scout/boombox"), 1),
		1
	);
	const turn = upright();
	for (const { geometry } of box.children) {
		geometry.applyMatrix4(turn);
	}
	const deep = (b) => b.max.z - b.min.z;
	strip(box, (b) => deep(b) < 0.4);
	return settle(box, 1);
}

/** The toolbox, 1 wide, without the pieces that reach above its lid. */
async function toolbox() {
	const box = baked(await loadModel("weapons/c_models/c_toolbox/c_toolbox"), 1);
	for (const { geometry } of box.children) {
		geometry.rotateX(Math.PI / 2);
	}
	settle(box, 1);
	strip(box, (b) => b.min.y < 0.5);
	return settle(box, 1);
}

let model = null;

export const upgradeMusicLostTune = {
	build: () => model,
	fit: 0.88,
	async load() {
		const [music, tools] = await Promise.all([boombox(), toolbox()]);
		const lid = new Box3().setFromObject(tools).max.y;
		model = new Group();
		model.add(tools, put(music, [0, lid, 0], [0, 0, 0]));
	},
	pose: { x: 0.35, y: -0.45, z: 0 },
	real: true,
};
