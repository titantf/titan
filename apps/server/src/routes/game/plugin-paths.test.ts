// A path that a plugin asks titan-api for starts with "/" (#3578). One without
// it never leaves the game server: "players/%s/pets" left Feed Pet, Pet Title
// and the list of pets in !pets empty, and nothing said why.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

const ROOT = join(import.meta.dir, "..", "..", "..", "..", "..");
const PLUGINS = [
	"game/server/plugins",
	"game/tf/addons/sourcemod/scripting",
] as const;
const FOOD = /pets_tf2.food\.sp$/;
/** The first argument of a call: a text or the name of what holds it. */
const CALL = /TitanAPI_(?:Get|Post)\((?:"([^"]*)"|(\w+)\s*,)/g;

/** The text that was written into `name` last before `end`, null when it is not a plain text. */
const lastText = (source: string, name: string, end: number): string | null => {
	const writes = new RegExp(
		`(?:\\b(?:FormatEx|Format|strcopy)\\(${name},[^";]*|#define\\s+${name}\\s+)"([^"]*)"`,
		"g"
	);
	return [...source.slice(0, end).matchAll(writes)].at(-1)?.[1] ?? null;
};

const paths = PLUGINS.flatMap((folder) =>
	[...new Glob("**/*.sp").scanSync(join(ROOT, folder))].flatMap((file) => {
		const source = readFileSync(join(ROOT, folder, file), "utf8");
		return [...source.matchAll(CALL)].flatMap((call) => {
			const path = call[1] ?? lastText(source, call[2] ?? "", call.index);
			return path === null ? [] : [{ file, path }];
		});
	})
);

test("every path that a plugin asks for starts with a slash", () => {
	expect(paths.length).toBeGreaterThan(60);
	expect(paths).toContainEqual({
		file: expect.stringMatching(FOOD),
		path: "/players/%s/pets",
	});
	expect(paths.filter(({ path }) => !path.startsWith("/"))).toEqual([]);
});
