/// <reference types="bun" />

/**
 * The board's look lives in three stylesheets that board.tsx imports. Its
 * class names were once shipped without any stylesheet (#583) and the board
 * drew as plain boxes, so this pins that every `hb-` class the board and its
 * drawings use has a rule, and that board.tsx still imports the sheets.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const HUD = import.meta.dir;
const SHEETS = ["hud-board.css", "hud-board-kit.css", "hud-board-art.css"];
const TSX = /\.tsx$/;
/** A class name, or the start of one built in a template (`hb-plate--${tone}`); never a custom property (`--hb-blu`). */
const CLASS = /(?<![\w-])hb-[a-z0-9]+(?:(?:__|--|-)[a-z0-9]+)*(?:__|--)?/g;
/** Modifiers that only mark an element for tools and tests, styled by no rule. */
const HOOKS = new Set(["hb-el--"]);

const walk = (dir: string, out: string[] = []): string[] => {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			walk(path, out);
		} else if (TSX.test(name)) {
			out.push(path);
		}
	}
	return out;
};

const css = SHEETS.map((sheet) => readFileSync(join(HUD, sheet), "utf8")).join(
	"\n"
);

const used = new Map<string, string>();
for (const file of walk(HUD)) {
	for (const [name] of readFileSync(file, "utf8").matchAll(CLASS)) {
		used.set(name, relative(HUD, file));
	}
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

function hasRule(name: string): boolean {
	const prefix = name.endsWith("--") || name.endsWith("__");
	const end = prefix ? "[a-z0-9]" : "(?![\\w-])";
	return new RegExp(`\\.${escaped(name)}${end}`).test(css);
}

describe("HUD board styles", () => {
	test("board.tsx imports every board stylesheet", () => {
		const board = readFileSync(join(HUD, "board.tsx"), "utf8");
		const missing = SHEETS.filter(
			(sheet) => !board.includes(`import "./${sheet}";`)
		);
		expect(missing).toEqual([]);
	});

	test("the board and its drawings use hb- classes", () => {
		expect(used.size).toBeGreaterThan(40);
	});

	test("every hb- class the board draws with has a rule", () => {
		const unstyled = [...used]
			.filter(([name]) => !(HOOKS.has(name) || hasRule(name)))
			.map(([name, file]) => `${name} (${file})`);
		expect(unstyled).toEqual([]);
	});
});
