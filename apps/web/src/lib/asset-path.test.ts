import { describe, expect, test } from "bun:test";
import { resolve, sep } from "node:path";

import { resolveAssetPath } from "./asset-path";

const TYPES = { ".glb": "model/gltf-binary", ".json": "application/json" };
const root = resolve("some", "assets");

describe("resolveAssetPath", () => {
	test("a file under the root, with its type", () => {
		expect(resolveAssetPath(root, ["m", "abc.glb"], TYPES)).toEqual({
			file: `${root}${sep}m${sep}abc.glb`,
			type: "model/gltf-binary",
		});
	});

	test("the extension is matched without case", () => {
		expect(resolveAssetPath(root, ["Manifest.JSON"], TYPES)?.type).toBe(
			"application/json"
		);
	});

	test("refuses to leave the root", () => {
		expect(resolveAssetPath(root, ["..", "secret.json"], TYPES)).toBeNull();
		expect(
			resolveAssetPath(root, ["m", "..", "..", "x.glb"], TYPES)
		).toBeNull();
		expect(
			resolveAssetPath(root, [resolve("other", "x.glb")], TYPES)
		).toBeNull();
	});

	test("refuses a sibling folder that shares the root's prefix", () => {
		expect(
			resolveAssetPath(root, ["..", "assets-private", "x.glb"], TYPES)
		).toBeNull();
	});

	test("refuses file types that are not listed", () => {
		expect(resolveAssetPath(root, ["notes.txt"], TYPES)).toBeNull();
		expect(resolveAssetPath(root, ["m"], TYPES)).toBeNull();
	});
});
