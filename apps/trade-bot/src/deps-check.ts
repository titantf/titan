// Asserts the versions the root `overrides` resolve for the bot's Steam
// libraries (README "Dependency audit"). Runs inside the Docker image in CI
// (`bun src/deps-check.ts`, job docker-images) and in test/runtime-deps.test.ts,
// so an image built without the overrides fails before it ships.
import { createRequire } from "node:module";

import SteamUser from "steam-user";

import { STEAM_USER_OPTIONS } from "./steam-options";

interface Expectation {
	from: string[];
	minMajor: number;
	name: string;
	/** The package name in its package.json, when installed under an alias. */
	realName?: string;
}

/** Each entry: the dependency chain from this app, and the lowest fixed major. */
export const EXPECTED_DEPS: Expectation[] = [
	{ from: ["steam-user"], minMajor: 2, name: "steam-appticket" },
	{ from: ["steam-user", "steam-appticket"], minMajor: 7, name: "protobufjs" },
	{
		from: ["steamcommunity"],
		minMajor: 4,
		name: "request",
		realName: "@cypress/request",
	},
	{ from: ["steamcommunity", "request"], minMajor: 5, name: "tough-cookie" },
	{ from: ["steamcommunity", "request"], minMajor: 4, name: "form-data" },
	{ from: ["steamcommunity"], minMajor: 1, name: "cheerio" },
];

/** Resolves each expected dependency; returns problems (empty = ok) and the versions. */
export function checkDeps(base = import.meta.url): {
	problems: string[];
	versions: Record<string, string>;
} {
	const problems: string[] = [];
	const versions: Record<string, string> = {};
	for (const dep of EXPECTED_DEPS) {
		let req = createRequire(base);
		for (const hop of dep.from) {
			req = createRequire(req.resolve(hop));
		}
		const label = [...dep.from, dep.name].join(" → ");
		const pkg = req(`${dep.name}/package.json`) as {
			name: string;
			version: string;
		};
		versions[label] = `${pkg.name}@${pkg.version}`;
		if ((dep.realName ?? dep.name) !== pkg.name) {
			problems.push(`${label}: resolved ${pkg.name}, want ${dep.realName}`);
		}
		if (Number(pkg.version.split(".")[0]) < dep.minMajor) {
			problems.push(`${label}: ${pkg.version} < ${dep.minMajor}.x`);
		}
	}
	// TCP CMs are broken on Bun (src/steam-options.ts).
	if (STEAM_USER_OPTIONS.protocol !== SteamUser.EConnectionProtocol.WebSocket) {
		problems.push("STEAM_USER_OPTIONS.protocol is not WebSocket");
	}
	return { problems, versions };
}

if (import.meta.main) {
	const { problems, versions } = checkDeps();
	for (const [label, version] of Object.entries(versions)) {
		console.log(`${label}: ${version}`);
	}
	if (problems.length > 0) {
		for (const p of problems) {
			console.error(`deps-check: ${p}`);
		}
		process.exit(1);
	}
	console.log("trade-bot deps ok");
	// steam-user keeps handles open after import.
	process.exit(0);
}
