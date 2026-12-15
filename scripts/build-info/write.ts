#!/usr/bin/env bun
// Write an app's build-info.json during its image build (see build-info.ts).
//   bun scripts/build-info/write.ts <app> <out.json> [--env <file>]
// <app> is the folder under apps/. --env also writes the NEXT_PUBLIC_BUILD_*
// exports the web build sources before `next build`.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { publicEnvLines, resolveBuildInfo } from "./build-info";

const [app, out, flag, envOut] = process.argv.slice(2);
if (!(app && out) || (flag && flag !== "--env") || (flag && !envOut)) {
	console.error("usage: write.ts <app> <out.json> [--env <file>]");
	process.exit(64);
}

const root = join(import.meta.dir, "..", "..");
const manifest = join(root, "apps", app, "package.json");
const pkg = existsSync(manifest)
	? (JSON.parse(readFileSync(manifest, "utf8")) as { version?: unknown })
	: {};

const info = resolveBuildInfo({
	app,
	docsUrl: app === "web" ? process.env.NEXT_PUBLIC_DOCS_URL : null,
	env: process.env,
	now: new Date(),
	stamp: readFileSync(join(import.meta.dir, "commit.txt"), "utf8"),
	version: typeof pkg.version === "string" ? pkg.version : null,
});

writeFileSync(out, `${JSON.stringify(info, null, 2)}\n`);
if (envOut) {
	writeFileSync(envOut, publicEnvLines(info));
}
console.log(
	info.commit
		? `build-info: ${app} ${info.commit.slice(0, 7)} build ${info.build ?? "?"}`
		: `build-info: ${app} has no commit (not built from git archive)`
);
