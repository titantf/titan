import { describe, expect, test } from "bun:test";

import { ORIGIN_BONE, putOn, type StageItem } from "../src/dress";

const THREE = await import("three");

type Bone = InstanceType<typeof THREE.Bone>;
type Node = InstanceType<typeof THREE.Object3D>;

/** Bones by [name, parent name], parents first. */
function skeleton(root: Node, bones: [string, string | null][]) {
	const byName = new Map<string, Bone>();
	for (const [name, parent] of bones) {
		const bone = new THREE.Bone();
		bone.name = name;
		bone.position.set(byName.size, 1, 0);
		(parent ? (byName.get(parent) as Bone) : root).add(bone);
		byName.set(name, bone);
	}
	return byName;
}

/** A Demoman-like class model: a body, the weapon bone in the right hand,
 * the shield bone on the left forearm, the medal on the chest, a coat bone. */
function classModel() {
	const root = new THREE.Group();
	const bones = skeleton(root, [
		["bip_pelvis", null],
		["bip_spine_3", "bip_pelvis"],
		["bip_head", "bip_spine_3"],
		["medal_bone", "bip_spine_3"],
		["prp_coat_back", "bip_pelvis"],
		["bip_hand_R", "bip_spine_3"],
		["weapon_bone", "bip_hand_R"],
		["weapon_bone_1", "weapon_bone"],
		["bip_lowerArm_L", "bip_spine_3"],
		["weapon_targe", "bip_lowerArm_L"],
	]);
	return { bones, root };
}

/** An item GLB's scene: one mesh skinned to every bone it names. */
function itemScene(bones: [string, string | null][]) {
	const scene = new THREE.Group();
	const own = [...skeleton(scene, bones).values()];
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute(
		"position",
		new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3)
	);
	geometry.setAttribute(
		"skinIndex",
		new THREE.Uint16BufferAttribute(new Array(12).fill(0), 4)
	);
	geometry.setAttribute(
		"skinWeight",
		new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4)
	);
	const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
	scene.updateMatrixWorld(true);
	mesh.bind(new THREE.Skeleton(own));
	scene.add(mesh);
	return scene;
}

/** The item's meshes on the merc once put on, and the merc. */
async function wear(
	item: [string, string | null][],
	how: Partial<StageItem> = {}
) {
	const merc = classModel();
	await putOn(
		THREE,
		() => Promise.resolve({ scene: itemScene(item) }),
		"/a",
		merc.root,
		[{ model: "item", ...how }]
	);
	const meshes = merc.root.children.filter(
		(child) => child.userData.stageItem
	) as InstanceType<typeof THREE.SkinnedMesh>[];
	return { meshes, merc };
}

/** The class bones each of the item's bones is carried by, once put on. */
async function carriers(item: [string, string | null][]) {
	const { meshes, merc } = await wear(item);
	const [mesh] = meshes as [InstanceType<typeof THREE.SkinnedMesh>];
	for (const bone of mesh.skeleton.bones) {
		// The class's own bone (or its model origin), not a copy of the
		// item's.
		expect(
			bone.name === ORIGIN_BONE
				? merc.root.children.includes(bone)
				: merc.bones.get(bone.name) === bone
		).toBe(true);
	}
	return mesh.skeleton.bones.map((bone) => bone.name);
}

describe("bonemerge: every bone the class has, by name", () => {
	test("a shield rides the class's weapon_targe on the forearm", async () => {
		expect(await carriers([["weapon_targe", null]])).toEqual(["weapon_targe"]);
	});

	test("a medal rides medal_bone and a coat its prp_ bone", async () => {
		expect(
			await carriers([
				["bip_pelvis", null],
				["medal_bone", "bip_pelvis"],
				["prp_coat_back", "bip_pelvis"],
			])
		).toEqual(["bip_pelvis", "medal_bone", "prp_coat_back"]);
	});

	test("a weapon part the class animates rides the class's bone of it", async () => {
		expect(
			await carriers([
				["weapon_bone", null],
				["weapon_bone_1", "weapon_bone"],
				["weapon_bone_2", "weapon_bone_1"],
			])
		).toEqual(["weapon_bone", "weapon_bone_1", "weapon_bone_1"]);
	});

	test("a bone the class lacks rides the nearest one above it it has", async () => {
		// The Crone's Dome: its brim bone hangs under bip_head.
		expect(
			await carriers([
				["bip_head", null],
				["bip_head_1", "bip_head"],
			])
		).toEqual(["bip_head", "bip_head"]);
	});

	test("a bone with no class bone at or above it rides the model origin", async () => {
		// TF2 draws it at the player's origin by its own rest.
		expect(
			await carriers([
				["weapon_bone", null],
				["stat_clock", null],
			])
		).toEqual(["weapon_bone", ORIGIN_BONE]);
		expect(await carriers([["jiggle", null]])).toEqual([ORIGIN_BONE]);
	});

	test("names match without regard to case, as TF2's lookup does", async () => {
		expect(await carriers([["BIP_Head", null]])).toEqual(["bip_head"]);
	});
});

describe("a weapon's second model while the weapon is in the pack", () => {
	test("is worn when it rides the body (a banner's backpack)", async () => {
		const { meshes } = await wear([["bip_spine_3", null]], { packed: true });
		expect(meshes).toHaveLength(1);
	});

	test("is put away with the gun when it rides the gun's bones", async () => {
		const { meshes } = await wear([["weapon_bone", null]], { packed: true });
		expect(meshes).toHaveLength(0);
	});
});
