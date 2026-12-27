import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { legendFace } from "./legend-face";
import { SEVEN } from "./legends-seven-data";

const PUBLIC = join(import.meta.dir, "../../../public");

describe("legendFace", () => {
	it("gives each of the seven their own picture, which exists", () => {
		const faces = SEVEN.map((legend) => legendFace(legend.name));
		expect(faces).toEqual(
			SEVEN.map((legend) => `/legends/seven/face/${legend.id}.webp`)
		);
		expect(new Set(faces).size).toBe(SEVEN.length);
		for (const face of faces) {
			expect(existsSync(join(PUBLIC, face ?? "missing"))).toBe(true);
		}
	});

	it("reads the name in any case and gives nothing for a stranger", () => {
		const [first] = SEVEN;
		expect(legendFace(` ${first?.name.toUpperCase()} `)).toBe(
			`/legends/seven/face/${first?.id}.webp`
		);
		expect(legendFace("Somebody else")).toBeNull();
		expect(legendFace("constructor")).toBeNull();
	});
});
