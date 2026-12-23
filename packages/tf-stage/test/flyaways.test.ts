import { describe, expect, test } from "bun:test";
import {
	AnimationClip,
	Bone,
	QuaternionKeyframeTrack,
	VectorKeyframeTrack,
} from "three";

import { dropFlyaways, MAX_STRETCH } from "../src/flyaways";

/** A pelvis with a dog tag hanging 2.7 units below it, like the Scout. */
function rig() {
	const pelvis = new Bone();
	pelvis.name = "bip_pelvis";
	pelvis.position.set(0, 47.3, -1.6);
	const tag = new Bone();
	tag.name = "bip_dogtag_1";
	tag.position.set(0, -2.7, 0);
	pelvis.add(tag);
	return pelvis;
}

const names = (clip: AnimationClip) => clip.tracks.map((t) => t.name);

describe("dropFlyaways (#454)", () => {
	test("drops a move that throws a bone hundreds of units away", () => {
		const clip = new AnimationClip("idle", 1, [
			new VectorKeyframeTrack(
				"bip_pelvis.position",
				[0, 1],
				[-1.6, 5.2, 47, -8.4, -4.4, 45.5]
			),
			new VectorKeyframeTrack(
				"bip_dogtag_1.position",
				[0, 1],
				[0, -314.8, -397.3, 0, -314.8, -397.3]
			),
			new QuaternionKeyframeTrack(
				"bip_dogtag_1.quaternion",
				[0, 1],
				[0, 0, 0, 1, 0, 0, 0, 1]
			),
		]);
		dropFlyaways(clip, rig());
		expect(names(clip)).toEqual([
			"bip_pelvis.position",
			"bip_dogtag_1.quaternion",
		]);
	});

	test("keeps a real move, such as a prop handed from hip to hand", () => {
		const clip = new AnimationClip("proud", 1, [
			new VectorKeyframeTrack(
				"bip_dogtag_1.position",
				[0, 1],
				[0, -2.7, 0, 0, 30, 10]
			),
		]);
		dropFlyaways(clip, rig());
		expect(names(clip)).toEqual(["bip_dogtag_1.position"]);
		expect(MAX_STRETCH).toBeGreaterThan(36);
		expect(MAX_STRETCH).toBeLessThan(500);
	});

	test("leaves tracks of bones the model does not have", () => {
		const clip = new AnimationClip("idle", 1, [
			new VectorKeyframeTrack("prp_hat.position", [0], [900, 0, 0]),
		]);
		dropFlyaways(clip, rig());
		expect(names(clip)).toEqual(["prp_hat.position"]);
	});
});
