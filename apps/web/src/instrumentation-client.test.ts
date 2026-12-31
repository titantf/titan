import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { config } from "zod/v4/core";

const ENTRY = join(import.meta.dir, "instrumentation-client.ts");
const LINE_COMMENT = /^\s*\/\/.*$/gmu;
/** A static or dynamic import of zod or any of its entry points. */
const ZOD_IMPORT = /\bfrom\s+["']zod|\bimport\(\s*["']zod/u;

test("the browser entry turns zod's code generation off before any schema is built", async () => {
	const probes: string[] = [];
	const RealFunction = globalThis.Function;
	// Count every `Function(...)` call zod could make while the schema is built and used.
	globalThis.Function = new Proxy(RealFunction, {
		apply(target, self, args) {
			probes.push(String(args.at(-1)));
			return Reflect.apply(target, self, args);
		},
		construct(target, args) {
			probes.push(String(args.at(-1)));
			return Reflect.construct(target, args);
		},
	});
	try {
		await import("./instrumentation-client");
		expect(config().jitless).toBe(true);
		const schema = z.object({ id: z.string(), n: z.number() });
		expect(schema.parse({ id: "a", n: 1 })).toEqual({ id: "a", n: 1 });
	} finally {
		globalThis.Function = RealFunction;
	}
	expect(probes).toEqual([]);
});

test("zod loaded after the entry (the browser's order) adopts the flag", () => {
	// A fresh process, so zod is first loaded after the entry ran, as in the browser.
	const script = `await import(${JSON.stringify(ENTRY)});
const { config } = await import("zod/v4/core");
console.log(JSON.stringify(config()));`;
	const run = spawnSync(process.execPath, ["-e", script], {
		cwd: import.meta.dir,
		encoding: "utf8",
	});
	expect(run.status).toBe(0);
	expect(JSON.parse(run.stdout)).toMatchObject({ jitless: true });
});

test("the entry keeps zod out of every route's first load", () => {
	const source = readFileSync(ENTRY, "utf8").replace(LINE_COMMENT, "");
	expect(source).not.toMatch(ZOD_IMPORT);
	expect(ZOD_IMPORT.test('import { config } from "zod/v4/core";')).toBe(true);
});

test("low performance mode's Auto starts here, in a file of its own (#5179)", () => {
	const source = readFileSync(ENTRY, "utf8");
	expect(source).toContain('import("@/lib/lite-watch")');
	expect(source).not.toContain('from "@/lib/lite-watch"');
});
