/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { toast } from "./toast";

const SOURCE_RE = /\.tsx?$/u;
const SONNER_IMPORT_RE = /from\s+"sonner"/u;

describe("lazy toast", () => {
	test("returns the caller's id, or a new one per toast", () => {
		expect(toast.success("Saved", { id: "save" })).toBe("save");
		const first = toast.error("Failed");
		const second = toast("Hello");
		expect(first).not.toBe(second);
		expect(toast.custom(() => <span />, { id: 7 })).toBe(7);
		expect(toast.dismiss("save")).toBe("save");
	});

	test("only lib/toast.ts imports Sonner (it stays out of first-load JS)", () => {
		const src = fileURLToPath(new URL("../", import.meta.url));
		const offenders: string[] = [];
		const walk = (dir: string) => {
			for (const name of readdirSync(dir)) {
				const path = join(dir, name);
				if (statSync(path).isDirectory()) {
					walk(path);
				} else if (
					SOURCE_RE.test(name) &&
					!name.includes(".test.") &&
					!path.endsWith(join("lib", "toast.ts")) &&
					SONNER_IMPORT_RE.test(readFileSync(path, "utf8"))
				) {
					offenders.push(path.slice(src.length));
				}
			}
		};
		walk(src);
		expect(offenders).toEqual([]);
	});
});
