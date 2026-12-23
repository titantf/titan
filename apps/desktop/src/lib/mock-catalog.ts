// The live packs of 16 Dec 2026 (`?mock=catalog`), so a preview of Downloads
// is as long and as varied as the real page. The states are examples.
import type { PackView } from "./types";

const MB = 1024 * 1024;
const VERSION = "2026.12.14-3d4569f9";

export type CatalogEntry = [
	key: string,
	name: string,
	description: string,
	megabytes: number,
	files: number,
	status: PackView["status"],
];

const CATALOG: CatalogEntry[] = [
	[
		"core",
		"Titan Core",
		"Titan's custom item sounds, models, materials and particles (the former Titan DLC).",
		1407,
		7275,
		"installed",
	],
	[
		"maps-titan",
		"Titan Maps",
		"Eleven maps from the former Titan DLC: Orange, Higher Tower, Bowling Alley, DM Duel, the Teamcity sandbox and two achievement maps.",
		165,
		11,
		"installed",
	],
	[
		"mode-mvm",
		"Mann vs Machine",
		"Icons, robot models, materials and sounds for Titan's custom Mann vs Machine missions (the former MvM DLC).",
		956,
		6576,
		"outdated",
	],
	[
		"maps-cp",
		"Control Point Maps",
		"Custom control point and attack/defend maps from Titan's map library.",
		750,
		27,
		"not_installed",
	],
	[
		"maps-koth",
		"King of the Hill Maps",
		"Custom King of the Hill maps from Titan's map library.",
		851,
		18,
		"not_installed",
	],
	[
		"maps-payload",
		"Payload Maps",
		"Custom Payload and Payload Race maps from Titan's map library.",
		694,
		16,
		"not_installed",
	],
	[
		"maps-ctf",
		"Capture the Flag Maps",
		"Custom Capture the Flag maps from Titan's map library.",
		246,
		8,
		"not_installed",
	],
	[
		"maps-arena",
		"Arena Maps",
		"Custom Arena maps from Titan's map library.",
		462,
		17,
		"not_installed",
	],
	[
		"maps-ma",
		"Machine Attacks Maps",
		"Machine Attacks campaign maps (Episodes 1–16b) for Mann vs Machine.",
		1258,
		21,
		"not_installed",
	],
	[
		"maps-mvm",
		"Mann vs Machine Maps",
		"Custom Mann vs Machine maps from Titan's map library (excluding Machine Attacks).",
		6731,
		253,
		"not_installed",
	],
	[
		"mode-vsh",
		"Versus Saxton Hale",
		"Versus Saxton Hale maps from Titan's map library.",
		3160,
		128,
		"not_installed",
	],
	[
		"mode-deathrun",
		"Deathrun",
		"Deathrun maps from Titan's map library.",
		1964,
		35,
		"not_installed",
	],
	[
		"mode-surf",
		"Surf",
		"Surf maps from Titan's map library.",
		1187,
		26,
		"installed",
	],
	[
		"mode-jump",
		"Jump and Bunny Hop",
		"Rocket jump, sticky jump and bunny hop maps.",
		1247,
		29,
		"not_installed",
	],
	[
		"mode-prophunt",
		"Prop Hunt",
		"Prop Hunt maps from Titan's map library.",
		1045,
		51,
		"not_installed",
	],
	[
		"mode-szf",
		"Super Zombie Fortress",
		"Super Zombie Fortress maps from Titan's map library.",
		1473,
		42,
		"not_installed",
	],
	[
		"mode-zombie",
		"Zombie Mod and Zombie Escape",
		"Zombie Mod, Zombie Escape and Zombie Infection maps from Titan's map library.",
		967,
		51,
		"not_installed",
	],
	[
		"mode-dodgeball",
		"Dodgeball",
		"Dodgeball maps from Titan's map library.",
		264,
		27,
		"not_installed",
	],
	[
		"mode-ff2",
		"Freak Fortress",
		"Models, materials and sounds for every Freak Fortress boss on Titan's servers, and the arena dome.",
		110,
		321,
		"not_installed",
	],
	[
		"maps-winter",
		"Winter Maps",
		"Snow and winter-themed maps for the December events.",
		621,
		29,
		"installed",
	],
];

export const catalogPacks = (
	entries: readonly CatalogEntry[] = CATALOG
): PackView[] =>
	entries.map(([key, name, description, megabytes, fileCount, status]) => {
		const size = megabytes * MB;
		const treeHash = `${key}-${VERSION}`;
		return {
			busy: false,
			description,
			folder: null,
			key,
			local:
				status === "not_installed"
					? null
					: {
							fileCount,
							installedAt: Math.floor(Date.now() / 1000) - 86_400,
							size,
							treeHash: status === "installed" ? treeHash : "old",
							version: status === "installed" ? VERSION : "2026.12.01-91ab33e0",
						},
			name,
			remote: {
				description,
				fileCount,
				key,
				name,
				publishedAt: "2026-12-14T19:00:00.000Z",
				target: "tf",
				totalSize: size,
				treeHash,
				version: VERSION,
			},
			status,
			target: "tf",
		};
	});
