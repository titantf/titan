// Browser mock of the HUDs page's commands (src-tauri/src/custom/huds.rs).
// Scenarios:
// - `tf2-running`: Steam says TF2 is running until `window.closeTf2()`;
// - `tf2-unknown`: Steam doesn't say (macOS);
// - `no-huds`: the custom folder has no HUD;
// - `two-huds`: two HUDs are on at once.
import type { Hud, HudCommands, HudDesign } from "./huds";
import type { CustomEntry, PackView } from "./types";

type HudsMock = {
	[K in Exclude<keyof HudCommands, "list_mod_conflicts">]: (
		args: HudCommands[K]["args"]
	) => HudCommands[K]["result"];
};

const NOT_FOLDER = /[^a-z0-9]+/gu;
const EDGE_DASHES = /^-+|-+$/gu;
/** What titan.tf's builds come to. */
const BUILT = { fileCount: 24, size: 180 * 1024 };

const nameIn = (design: HudDesign) =>
	(JSON.parse(design.layout) as { name: string }).name;

export function createHudsMock({
	conflicts,
	custom,
	enable,
	fail,
	isOn,
	packs,
	scenarios,
}: {
	conflicts: (key: string) => string[];
	custom: { get: () => CustomEntry[]; set: (next: CustomEntry[]) => void };
	enable: (name: string, enabled: boolean) => void;
	fail: (code: string, message: string) => Error;
	isOn: (key: string) => boolean;
	packs: PackView[];
	scenarios: ReadonlySet<string>;
}): HudsMock {
	let running: boolean | null = scenarios.has("tf2-running");
	if (scenarios.has("tf2-unknown")) {
		running = null;
	}
	if (typeof window !== "undefined") {
		Object.assign(window, {
			closeTf2: () => {
				running = false;
			},
		});
	}
	if (scenarios.has("no-huds")) {
		custom.set(custom.get().filter((e) => e.contentType !== "hud"));
	} else if (scenarios.has("two-huds")) {
		enable("rayshud", true);
	}

	/** The HUDs of the builder, by folder. */
	const designs = new Map<string, HudDesign>();
	const made = (folder: string) => {
		const design = designs.get(folder);
		return design ? nameIn(design) : null;
	};

	const list = (): Hud[] => {
		const own = custom
			.get()
			.filter((e) => e.contentType === "hud")
			.map(({ enabled, fileCount, name, size, source }) => ({
				enabled,
				fileCount,
				made: made(name),
				name,
				pack: null,
				size,
				source,
			}));
		const mysthud = packs.find((p) => p.key === "mysthud");
		const fromPacks = mysthud?.local
			? [
					{
						enabled: isOn("mysthud"),
						fileCount: mysthud.local.fileCount,
						name: "titan-mysthud",
						pack: "mysthud",
						size: mysthud.local.size,
					},
				]
			: [];
		return [...own, ...fromPacks].sort(
			(a, b) =>
				Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name)
		);
	};

	/** A folder no other HUD has. */
	const folderOf = (design: HudDesign) => {
		const slug = nameIn(design)
			.toLowerCase()
			.replace(NOT_FOLDER, "-")
			.replace(EDGE_DASHES, "");
		const folder = slug ? `${slug}-hud` : "titan-hud";
		const taken = new Set(custom.get().map((e) => e.name));
		let free = folder;
		for (let n = 2; taken.has(free); n += 1) {
			free = `${folder}-${n}`;
		}
		return free;
	};

	const needsClosed = () => {
		if (running) {
			throw fail("GAME_RUNNING", "TF2 is running. Close it and try again.");
		}
	};

	return {
		install_built_hud: ({ design }) => {
			needsClosed();
			const folder = folderOf(design);
			const parked = list()
				.filter((h) => h.enabled)
				.map((h) => h.name);
			for (const name of parked) {
				enable(name, false);
			}
			designs.set(folder, design);
			custom.set([
				...custom.get(),
				{
					...BUILT,
					chunks: [],
					conflicts: 0,
					contentType: "hud",
					enabled: true,
					kind: "folder",
					modified: Math.floor(Date.now() / 1000),
					name: folder,
					origin: { kind: "manual" },
				},
			]);
			return { folder, parked };
		},
		list_huds: list,
		park_hud: ({ name }) => {
			needsClosed();
			enable(name, false);
			return null;
		},
		read_built_hud: ({ name }) => {
			const design = designs.get(name);
			if (!design) {
				throw fail("NOT_FOUND", "That isn't there any more.");
			}
			return design;
		},
		save_built_hud: () => null,
		save_hud_file: () => null,
		save_hud_layout: () => null,
		tf2_hud_fonts: () => [],
		tf2_running: () => running,
		use_hud: ({ name }) => {
			needsClosed();
			// An upgrade station makes room for another one, not for a HUD.
			const others = name.startsWith("titan-mvm-upgrades")
				? conflicts(name.replace("titan-", ""))
				: list()
						.filter((h) => h.enabled && h.name !== name)
						.map((h) => h.name);
			for (const other of others) {
				enable(other, false);
			}
			enable(name, true);
			return others;
		},
	};
}
