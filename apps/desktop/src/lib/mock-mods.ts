// Browser mock of the HUDs and mods (src-tauri/src/content/mods/) and of every
// download's file list (content/files.rs), split out of mock.ts. Scenario:
// - `old-mysthud`: an older mysthud is installed, so it has an update.
import type { PackFile } from "./files-tree";
import { createHudsMock } from "./mock-huds";
import type { Commands, CustomEntry, PackView } from "./types";

const KB = 1024;
const DAY = 86_400;
const NOW = Math.floor(Date.now() / 1000);
const OLD_MYSTHUD = "1.0.6";

const STATION_FILES: [path: string, size: number][] = [
	["info.vdf", 71],
	["resource/ui/hudupgradepanel.res", 15_525],
	["resource/ui/upgradeboxdialog.res", 2419],
	["resource/ui/upgradebuypanel.res", 4803],
	["scripts/ma_pu/mvm_pu.txt", 14_001],
	["scripts/ma_pu/mvm_pu_demoman.txt", 4933],
	["scripts/ma_pu/mvm_pu_engineer.txt", 3407],
	["scripts/ma_pu/mvm_pu_heavy.txt", 3463],
	["scripts/ma_pu/mvm_pu_medic.txt", 2120],
	["scripts/ma_pu/mvm_pu_melee.txt", 1744],
	["scripts/ma_pu/mvm_pu_pa.txt", 8321],
	["scripts/ma_pu/mvm_pu_po.txt", 13_747],
	["scripts/ma_pu/mvm_pu_pyro.txt", 3269],
	["scripts/ma_pu/mvm_pu_scout.txt", 2407],
	["scripts/ma_pu/mvm_pu_sniper.txt", 2081],
	["scripts/ma_pu/mvm_pu_soldier.txt", 2957],
	["scripts/ma_pu/mvm_pu_spy.txt", 2906],
];

/** The same names, sizes and dates as content/mods/catalog.rs. */
const MODS: [
	key: string,
	name: string,
	description: string,
	version: string,
	publishedAt: string,
	bytes: number,
	files: number,
][] = [
	[
		"mysthud",
		"mysthud",
		"A clean, minimal TF2 HUD.",
		"1.0.7",
		"2026-12-16T06:54:55Z",
		12_378_818,
		638,
	],
	[
		"mvm-upgrades",
		"Enhanced MvM Upgrade HUD",
		"The upgrade station for Machine Attacks, in the classic TF2 look. It has room for the long upgrade lists of the newer maps.",
		"2023.02.04",
		"2023-02-04T15:05:45Z",
		46_114,
		17,
	],
	[
		"mvm-upgrades-ma",
		"Enhanced MvM Upgrade HUD (Machine Attacks look)",
		"The same upgrade station for Machine Attacks, in the Machine Attacks look.",
		"2023.02.04",
		"2023-02-04T15:05:45Z",
		46_114,
		17,
	],
	[
		"mvm-upgrades-premium",
		"Premium Upgrades HUD",
		'The older "Blue Moon Update" upgrade station for Machine Attacks. Use it only for older maps.',
		"4.1",
		"2018-03-30T16:40:15Z",
		22_060,
		17,
	],
	[
		"particle-reduction",
		"Particle Reduction",
		"Fewer particle effects from some weapons in Machine Attacks, for better performance.",
		"2022.08.13",
		"2022-08-13T10:55:39Z",
		217_905,
		9,
	],
	[
		"main-menu",
		"Main Menu Backgrounds",
		"Swaps TF2's four main menu backgrounds (2Fort, Gravel Pit, Upward and Mann vs. Machine) for Titan scenes made in SFM. Custom HUDs with their own main menu hide them.",
		"2021.08.29",
		"2021-08-29T00:00:00Z",
		7_930_764,
		13,
	],
	[
		"qr-spray",
		"Titan QR spray",
		"A QR code on a Titan blue tile, with the Titan sword in the middle. It opens titan.tf.",
		"2026.12.11",
		"2026-12-11T00:00:00Z",
		131_280,
		3,
	],
	[
		"payload-bar",
		"Clear Payload Bar",
		"Moves TF2's empty bomb meter off the payload bar on Attack on Teufort payload maps. For TF2's default HUD only.",
		"1.0",
		"2026-12-23T00:00:00Z",
		5061,
		2,
	],
];

export const isMod = (key: string) => MODS.some(([mod]) => mod === key);

export const modPacks = (scenarios: ReadonlySet<string>): PackView[] =>
	MODS.map(([key, name, description, version, publishedAt, bytes, files]) => {
		const old = key === "mysthud" && scenarios.has("old-mysthud");
		return {
			busy: false,
			description,
			folder: null,
			key,
			local: old
				? {
						fileCount: files - 2,
						installedAt: NOW - DAY * 12,
						size: bytes,
						treeHash: OLD_MYSTHUD,
						version: OLD_MYSTHUD,
					}
				: null,
			name,
			remote: {
				description,
				fileCount: files,
				key,
				name,
				publishedAt,
				target: "tf",
				totalSize: bytes,
				treeHash: `${key}-${version}`,
				version,
			},
			status: old ? "outdated" : "not_installed",
			target: "tf",
		};
	});

const HUD_DIRS = [
	"#customizations/crosshairs",
	"#customizations/damage numbers",
	"materials/vgui/replay/thumbnails",
	"resource",
	"resource/fonts",
	"resource/ui",
	"resource/ui/econ",
	"scripts",
];
const PACK_DIRS = [
	"materials/models/player/items",
	"materials/vgui/titan",
	"models/weapons/c_models",
	"particles",
	"sound/titan/items",
	"sound/titan/music",
];
const EXTENSIONS: Record<string, string> = {
	"#customizations": "res",
	materials: "vtf",
	models: "mdl",
	particles: "pcf",
	resource: "res",
	scripts: "txt",
	sound: "mp3",
};

function dirsOf({ key, target }: PackView): string[] {
	if (target === "pictures") {
		return ["Screenshots", "Wallpapers"];
	}
	if (key === "mysthud") {
		return HUD_DIRS;
	}
	return key.startsWith("maps") ? ["maps"] : PACK_DIRS;
}

/** A download's files: the real names where they are few, else examples. */
export function filesOf(pack: PackView): PackFile[] {
	if (pack.key.startsWith("mvm-upgrades")) {
		return STATION_FILES.map(([path, size]) => ({ path, size }));
	}
	if (pack.key === "qr-spray") {
		return [
			{ path: "materials/vgui/logos/titan-qr.vtf", size: 131_280 },
			{ path: "materials/vgui/logos/titan-qr.vmt", size: 142 },
			{ path: "materials/vgui/logos/ui/titan-qr.vmt", size: 148 },
		];
	}
	if (pack.key === "payload-bar") {
		return [
			{ path: "info.vdf", size: 42 },
			{ path: "resource/ui/hudmannvsmachinestatus.res", size: 5019 },
		];
	}
	const { fileCount, totalSize } = pack.remote ?? {
		fileCount: 0,
		totalSize: 0,
	};
	const dirs = dirsOf(pack);
	const each = totalSize / Math.max(1, fileCount);
	return Array.from({ length: fileCount }, (_, i) => {
		const dir = dirs[i % dirs.length] ?? "";
		const [top = ""] = dir.split("/");
		const extension = EXTENSIONS[top] ?? (dir === "maps" ? "bsp" : "jpg");
		return {
			path: `${dir}/${pack.key}_${String(i + 1).padStart(3, "0")}.${extension}`,
			size: Math.round(Math.max(KB / 4, each * (0.5 + (i % 11) / 10))),
		};
	});
}

type ModCommands = {
	[K in
		| "list_mod_conflicts"
		| "list_pack_files"
		| "set_custom_entry_enabled"]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"];
};

export function createModsMock({
	custom,
	fail,
	packs,
	scenarios,
}: {
	custom: { get: () => CustomEntry[]; set: (next: CustomEntry[]) => void };
	fail: (code: string, message: string) => Error;
	packs: PackView[];
	scenarios: ReadonlySet<string>;
}) {
	const find = (key: string) => packs.find((p) => p.key === key);
	const isOn = (key: string) => {
		const pack = find(key);
		return Boolean(pack?.local) && pack?.status !== "disabled";
	};

	/** Like Rust: the enabled HUDs that do the same as this one. */
	const conflicts = (key: string): string[] => {
		if (isOn(key)) {
			return [];
		}
		if (key === "mysthud") {
			return custom
				.get()
				.filter((e) => e.enabled && e.contentType === "hud")
				.map((e) => e.name);
		}
		return key.startsWith("mvm-upgrades")
			? packs
					.filter((p) => p.key.startsWith("mvm-upgrades") && isOn(p.key))
					.map((p) => `titan-${p.key}`)
			: [];
	};

	const enable = (name: string, enabled: boolean) => {
		custom.set(
			custom
				.get()
				.map((e) => (e.name === name ? { ...e, conflicts: 0, enabled } : e))
		);
		const pack = packs.find((p) => `titan-${p.key}` === name);
		if (pack?.local) {
			pack.status = enabled ? "installed" : "disabled";
		}
	};

	const huds = createHudsMock({
		conflicts,
		custom,
		enable,
		fail,
		isOn,
		packs,
		scenarios,
	});

	const commands: ModCommands & typeof huds = {
		...huds,
		list_mod_conflicts: ({ key }) => conflicts(key),
		list_pack_files: ({ key }) => {
			const pack = find(key);
			if (!pack) {
				throw fail("NOT_FOUND", "That isn't there any more.");
			}
			return filesOf(pack);
		},
		set_custom_entry_enabled: ({ enabled, name }) => {
			enable(name, enabled);
			return null;
		},
	};

	return {
		commands,
		/** What an install of this HUD turns off first. */
		turnOff: (key: string) => {
			const others = conflicts(key);
			for (const other of others) {
				enable(other, false);
			}
			return others;
		},
	};
}
