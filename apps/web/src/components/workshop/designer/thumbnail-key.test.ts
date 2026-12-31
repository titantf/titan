import { describe, expect, test } from "bun:test";
import { designerKind } from "@hype/contracts/workshop-designer";

import { waveBars } from "./thumbnail-draw";
import { thumbnailKey } from "./thumbnail-key";

const SPEC = {
	color: "",
	kind: designerKind("join-message"),
	name: "Horn",
	quality: "Rare",
	text: "",
};

/** A cut of 280 samples with one loud moment. */
const cutWith = (loudAt: number) => {
	const samples = new Float32Array(280).fill(0.1);
	samples[loudAt] = 1;
	return samples;
};
const keyOf = (samples: Float32Array) => thumbnailKey(SPEC, waveBars(samples));

describe("thumbnailKey", () => {
	test("another cut of the same length is drawn again", () => {
		expect(keyOf(cutWith(200))).not.toBe(keyOf(cutWith(10)));
	});

	test("the same cut read again is the same picture", () => {
		expect(keyOf(cutWith(10))).toBe(keyOf(cutWith(10)));
	});

	test("changes with the words and the quality", () => {
		const key = thumbnailKey(SPEC, []);
		expect(thumbnailKey({ ...SPEC, name: "Bell" }, [])).not.toBe(key);
		expect(thumbnailKey({ ...SPEC, quality: "Common" }, [])).not.toBe(key);
	});
});
