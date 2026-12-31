import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MUSIC_ITEM_ART } from "@hype/contracts/music-item-art";

// Every music track has a picture file of its own (#5173).
const PUBLIC = join(import.meta.dir, "../../public");

describe("music item pictures", () => {
	test("each track's picture is there, and no two look the same", () => {
		const seen = new Map<string, string>();
		for (const [name, path] of Object.entries(MUSIC_ITEM_ART)) {
			const file = join(PUBLIC, path);
			expect({ name, there: existsSync(file) }).toEqual({ name, there: true });
			const hash = createHash("sha256")
				.update(readFileSync(file))
				.digest("hex");
			expect({ name, sameAs: seen.get(hash) }).toEqual({
				name,
				sameAs: undefined,
			});
			seen.set(hash, name);
		}
	});
});
