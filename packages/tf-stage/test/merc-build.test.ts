import { describe, expect, test } from "bun:test";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { HELD_MARK } from "../src/dress";
import type { StageKit } from "../src/kit";
import { buildMerc } from "../src/merc-build";
import type { Stances } from "../src/stance";

const THREE = await import("three");
const { clone } = await import("three/examples/jsm/utils/SkeletonUtils.js");

type Node = InstanceType<typeof THREE.Object3D>;

const kit = { cloneSkinned: clone, THREE } as unknown as StageKit;

/** A mesh skinned to one bone, as a weapon or a body part is. */
function skinnedOn(bone: InstanceType<typeof THREE.Bone>) {
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute(
		"position",
		new THREE.Float32BufferAttribute([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0], 3)
	);
	geometry.setAttribute(
		"skinIndex",
		new THREE.Uint16BufferAttribute(new Array(12).fill(0), 4)
	);
	geometry.setAttribute(
		"skinWeight",
		new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4)
	);
	const mesh = new THREE.SkinnedMesh(
		geometry,
		new THREE.MeshStandardMaterial()
	);
	mesh.add(bone);
	mesh.bind(new THREE.Skeleton([bone]));
	return mesh;
}

/** A class model: pelvis, a right hand with its weapon_bone, a body mesh,
 * and an idle clip. */
function classModel(): GLTF {
	const scene = new THREE.Group();
	const pelvis = new THREE.Bone();
	pelvis.name = "bip_pelvis";
	const hand = new THREE.Bone();
	hand.name = "bip_hand_R";
	hand.position.set(0.3, 1, 0);
	const weaponBone = new THREE.Bone();
	weaponBone.name = "weapon_bone";
	hand.add(weaponBone);
	pelvis.add(hand);
	const body = skinnedOn(pelvis);
	scene.add(body);
	const idle = new THREE.AnimationClip("idle", 1, [
		new THREE.QuaternionKeyframeTrack(
			"bip_hand_R.quaternion",
			[0, 1],
			[0, 0, 0, 1, 0, 0, 0, 1]
		),
	]);
	return { animations: [idle], scene } as unknown as GLTF;
}

/** Every weapon GLB loads as one mesh skinned to its own weapon_bone. */
const load = () => {
	const bone = new THREE.Bone();
	bone.name = "weapon_bone";
	const scene = new THREE.Group();
	scene.add(skinnedOn(bone));
	return Promise.resolve({ animations: [], scene } as unknown as GLTF);
};

const heldMeshes = (root: Node) => {
	const found: Node[] = [];
	root.traverse((child) => {
		if (child.userData[HELD_MARK]) {
			found.push(child);
		}
	});
	return found;
};

const stances: Stances = {
	primary: { bip_hand_R: [0, 0, 0.2, 0.98] },
};

function build(pose: string, poses: Stances | null) {
	return buildMerc({
		base: "/a",
		gltf: classModel(),
		items: [{ held: true, model: "weapons/c_models/c_pistol/c_pistol" }],
		kit,
		load,
		pose,
		reducedMotion: true,
		skin: null,
		stances: poses,
	});
}

describe("buildMerc: the weapon in his hands", () => {
	test("is shown in its own slot's stand pose", async () => {
		const merc = await build("primary", stances);
		const held = heldMeshes(merc.root);
		expect(held).toHaveLength(1);
		expect(held.every((mesh) => mesh.visible)).toBe(true);
	});

	test("is put away when the class has no pose for its slot", async () => {
		const merc = await build("secondary", stances);
		expect(heldMeshes(merc.root).some((mesh) => mesh.visible)).toBe(false);
	});

	test("is put away when the stand poses did not load", async () => {
		const merc = await build("primary", null);
		expect(heldMeshes(merc.root).some((mesh) => mesh.visible)).toBe(false);
	});

	test("comes back when he is posed again in a slot he has a pose for", async () => {
		const merc = await build("secondary", stances);
		merc.pose("primary");
		expect(heldMeshes(merc.root).every((mesh) => mesh.visible)).toBe(true);
	});

	test("stays in his hands for a clip asked for by name", async () => {
		const merc = await build("proud", stances);
		expect(heldMeshes(merc.root).every((mesh) => mesh.visible)).toBe(true);
	});
});
