// Where TF2 is, for the browser mock. Scenarios:
// - `no-tf2`: not found on a Linux PC, until `window.installTf2()`;
// - `mac-no-tf2`: a Mac without any Wine bottle;
// - `mac-bottles`: a Mac with TF2 in a CrossOver and in a Whisky bottle;
// - `playing`: TF2 runs already (PLAY starts it in any scenario);
// - `playing-elsewhere`: on a server that isn't titan.tf's (#1319);
// - `tf2-menu`, `tf2-unknown`: in the menus; Steam doesn't show where;
// - `idle`: Idle mode's TF2 runs on SEA #2 (Settings → Idle mode);
// - `idle-auto`: the same, with Auto on SEA #3 (needs `signed-in`);
// - `idle-no-server`: Idle mode's TF2 opened, but got no server to join;
// - `idle-unknown`: the options it got can't be read;
// - `idle-starting`: Start was pressed, TF2 isn't open yet;
// - `idle-late`, `idle-joining`, `idle-not-joined`, `idle-left`: Steam hasn't
//   opened TF2 yet; on its way; never got there; was there;
// - `idle-kept`: Idle mode took over a TF2 that was open (Stop leaves it);
// - `tf2-updates`: PLAY updates two packs before TF2 starts (#1442);
// - `tf2-updating`: the same, until Play now skips it;
// - `stop-refused`: TF2 runs as administrator, so Stop can't close it;
// - `no-stop`: the system has no Stop (Linux).

import type { CurrentGame } from "./current-game";
import {
	type AutoRun,
	type GameCommands,
	type IdlePhase,
	idleWaits,
	type UpdatingPack,
} from "./game-run";
import { AUTO, idleServers } from "./idle-mode";
import { mockServers } from "./mock-servers";
import type { GameStatus, ProgressEvent, Settings } from "./types";

/** How long the mock's TF2 takes to open and to close. */
const GAME_MS = 900;
/** How long its packs take to update first. */
const UPDATE_MS = 4000;

/** What is updated before TF2 starts. */
const UPDATES: UpdatingPack[] = [
	{ key: "core", name: "Titan Core" },
	{ key: "maps", name: "Titan Maps" },
];

/** How far the first of them is, for a page that just loaded. */
export const mockUpdateProgress = (
	scenarios: ReadonlySet<string>
): ProgressEvent[] =>
	scenarios.has("tf2-updates") || scenarios.has("tf2-updating")
		? [
				{
					bytesDone: 45_000_000,
					bytesPerSec: 6_000_000,
					bytesTotal: 100_000_000,
					filesDone: 45,
					filesTotal: 100,
					key: "core",
					message: null,
					phase: "downloading",
				},
			]
		: [];

const DOUBTS: Record<string, IdlePhase> = {
	"idle-joining": "joining",
	"idle-late": "late",
	"idle-left": "left",
	"idle-no-server": "noServer",
	"idle-not-joined": "notJoined",
	"idle-starting": "starting",
	"idle-unknown": "unknown",
};

/** What titan.tf tells Auto (#1691). */
const AUTO_RUN: AutoRun = {
	boost: {
		activePlayers: 1,
		endsAtPlayers: 3,
		percent: 40,
		xpLeftToday: 3000,
	},
	reason: "helping",
	server: { id: "sea3", name: "Titan SEA #3 — MvM" },
};

/** Where TF2 is (src-tauri/src/current_game.rs). */
function mockCurrentGame(scenarios: ReadonlySet<string>): CurrentGame {
	if (scenarios.has("playing-elsewhere")) {
		return {
			address: "198.51.100.7:27015",
			map: "cp_dustbowl",
			name: "Dustbowl All Day | No Crits",
			state: "server",
		};
	}
	if (scenarios.has("playing")) {
		const [first] = mockServers;
		return {
			address: first?.address ?? null,
			map: first?.state?.map ?? null,
			name: "Titan SEA #1",
			state: "server",
		};
	}
	return {
		address: null,
		map: null,
		name: null,
		state: scenarios.has("tf2-unknown") ? "unknown" : "menu",
	};
}

const RUNNING = [
	"playing",
	"playing-elsewhere",
	"stop-refused",
	"tf2-menu",
	"tf2-unknown",
];

const fail = (code: string, message: string) =>
	Object.assign(new Error(message), { code });

/** PLAY, Idle mode, Stop and what Steam notes in between. */
export function createGameMock(
	scenarios: ReadonlySet<string>,
	settings: Settings
) {
	const doubt = Object.entries(DOUBTS).find(([name]) => scenarios.has(name));
	const autoNow = scenarios.has("idle-auto");
	let kept = scenarios.has("idle-kept");
	const idleNow = Boolean(doubt) || autoNow || kept || scenarios.has("idle");
	let opened: IdlePhase = doubt?.[1] ?? "running";
	let running =
		(idleNow && !idleWaits(opened)) ||
		RUNNING.some((name) => scenarios.has(name));
	let idle: IdlePhase | null = idleNow ? opened : null;
	let auto = autoNow ? AUTO_RUN : null;
	let updating: UpdatingPack[] = [];
	const updates = scenarios.has("tf2-updates");
	const holds = updates || scenarios.has("tf2-updating");
	if (idleNow) {
		settings.idleServer = autoNow ? AUTO : "sea2";
	}
	const later = (next: boolean) => {
		setTimeout(() => {
			running = next;
			idle = next && idle ? opened : null;
			auto = idle ? auto : null;
			kept = idle ? kept : false;
		}, GAME_MS);
		return null;
	};
	return {
		current_game: () => mockCurrentGame(scenarios),
		launch_tf2: () => {
			idle = null;
			auto = null;
			kept = false;
			if (holds && !running && updating.length === 0) {
				updating = UPDATES;
				if (updates) {
					setTimeout(() => {
						updating = [];
						later(true);
					}, UPDATE_MS);
				}
				return null;
			}
			updating = [];
			return later(true);
		},
		start_idle: ({ serverId }: { serverId: string }) => {
			if (running && scenarios.has("no-stop")) {
				throw fail("GAME_RUNNING", "TF2 is running. Close it and try again.");
			}
			if (serverId === AUTO && !scenarios.has("signed-in")) {
				throw fail("NOT_SIGNED_IN", "Sign in to use Auto.");
			}
			if (
				serverId !== AUTO &&
				!idleServers(mockServers).some((s) => s.serverId === serverId)
			) {
				throw fail(
					"INVALID",
					"That server is offline or locked now. Pick another one."
				);
			}
			settings.idleServer = serverId;
			auto = serverId === AUTO ? AUTO_RUN : null;
			// A TF2 the player had open stays theirs.
			kept = running && (kept || idle === null || idle === "noServer");
			opened = "running";
			idle = running ? "joining" : "starting";
			return later(true);
		},
		stop_tf2: () => {
			if (scenarios.has("stop-refused")) {
				throw fail(
					"INVALID",
					"TF2 runs as administrator, so Windows doesn't let the launcher close it. Close it in the game."
				);
			}
			if (kept) {
				idle = null;
				auto = null;
				kept = false;
				return null;
			}
			return later(false);
		},
		tf2_state: () => ({
			auto,
			canStop: !scenarios.has("no-stop"),
			idle,
			kept,
			running,
			updating,
		}),
	} satisfies {
		[K in keyof GameCommands]: (
			args: GameCommands[K]["args"]
		) => GameCommands[K]["result"];
	};
}

const LINUX_STEAM = "/home/player/.local/share/Steam";
const BOTTLES = "/Users/player/Library/Application Support/CrossOver/Bottles";
const WHISKY = "/Users/player/Library/Containers/com.isaacmarovitz.Whisky";
const STEAM = "drive_c/Program Files (x86)/Steam";
const TF2 = "steamapps/common/Team Fortress 2";

let installed = false;
if (typeof window !== "undefined") {
	Object.assign(window, {
		installTf2: () => {
			installed = true;
		},
	});
}

export const hasTf2 = (scenarios: ReadonlySet<string>) =>
	installed || !(scenarios.has("no-tf2") || scenarios.has("mac-no-tf2"));

/** The Steam folders with TF2 in them, and the bottle each is in. */
function finds(scenarios: ReadonlySet<string>, mac: boolean) {
	if (!hasTf2(scenarios)) {
		return [];
	}
	if (!mac) {
		return [{ bottle: null, steam: LINUX_STEAM }];
	}
	return [
		{ bottle: "CrossOver bottle “Steam”", steam: `${BOTTLES}/Steam/${STEAM}` },
		{
			bottle: "Whisky bottle “Games”",
			steam: `${WHISKY}/Bottles/5E1C/${STEAM}`,
		},
	];
}

export function mockGame(
	scenarios: ReadonlySet<string>,
	manual: string | null,
	notFound: string
): GameStatus {
	const mac = [...scenarios].some((name) => name.startsWith("mac-"));
	const found = finds(scenarios, mac);
	const candidates = found.map(({ bottle, steam }) => ({
		bottle,
		path: `${steam}/${TF2}`,
	}));
	const used = candidates.find((c) => c.path === manual) ?? candidates[0];
	return {
		bottle: used?.bottle ?? null,
		candidates,
		error: used ? null : notFound,
		install: used
			? {
					customDir: `${used.path}/tf/custom`,
					gameDir: used.path,
					patchVersion: "9530000",
					source: manual ? "manual" : "auto",
					tfDir: `${used.path}/tf`,
				}
			: null,
		libraries: found.map(({ steam }) => ({ hasTf2: true, path: steam })),
		pickFrom: mac && used ? BOTTLES : null,
		platform: mac ? "macos" : "linux",
		steamRoots: found.map(({ steam }) => steam),
	};
}
