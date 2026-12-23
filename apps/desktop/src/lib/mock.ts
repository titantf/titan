// Browser-only mock of the Rust backend (used when `isTauri()` is false).
// Keeps state in memory and simulates progress events so every screen can be
// exercised and screenshotted with `vite dev`.

import { createAccountMock } from "./mock-account";
import { createBanMock } from "./mock-ban";
import { mockCollections } from "./mock-collections";
import { createConnectionMock } from "./mock-connection";
import { createCustomMock, seedCustomEntries } from "./mock-custom";
import { createFavoritesMock } from "./mock-favorites";
import { createGameMock, hasTf2, mockGame } from "./mock-game";
import { createLegacyMock } from "./mock-legacy";
import { mockLiveEvents, noLiveEvents } from "./mock-live";
import { createMockMe } from "./mock-me";
import { createModsMock } from "./mock-mods";
import { createMockPacks, moveSplitPack, needsTf2 } from "./mock-packs";
import { createQueueMock } from "./mock-queue";
import { createSettingsMock } from "./mock-settings";
import { createShellMock } from "./mock-shell";
import { createSiteMock } from "./mock-site";
import { createUpdaterMock } from "./mock-updates";
import type {
	Account,
	CommandName,
	Commands,
	CustomEntry,
	Events,
	Settings,
} from "./types";

type Handler = (payload: never) => void;
const listeners = new Map<string, Set<Handler>>();

function emit<E extends keyof Events>(event: E, payload: Events[E]) {
	for (const handler of listeners.get(event) ?? []) {
		(handler as (p: Events[E]) => void)(payload);
	}
}

export function mockListen<E extends keyof Events>(
	event: E,
	handler: (payload: Events[E]) => void
): Promise<() => void> {
	const set = listeners.get(event) ?? new Set();
	// One entry per subscription, like Tauri's `listen` ids: the same handler
	// subscribed twice (StrictMode re-runs effects) must survive one unlisten.
	const subscription: Handler = (payload) =>
		(handler as (p: Events[E]) => void)(payload);
	set.add(subscription);
	listeners.set(event, set);
	return Promise.resolve(() => {
		set.delete(subscription);
	});
}

/**
 * Preview / e2e scenarios, from `?mock=a,b` on the page URL:
 * - `no-tf2`: TF2 isn't found (content and installations unavailable);
 * - `mac-no-tf2`, `mac-bottles`, `playing`, `idle`: see mock-game.ts;
 * - `signed-in`: start with a session;
 * - `age-unanswered`, `age-under16`, `worn-look`: see mock-me.ts;
 *   `age-fails`: the first answer isn't saved;
 * - `banned`, `ban-permanent`, `ban-lifts`, `ban-lands`: see mock-ban.ts;
 * - `sign-in-waits`: a started sign-in never comes back from the browser;
 * - `pack-damaged`: Verify finds a file missing;
 * - `account-offline`: a session exists but the API is unreachable;
 * - `servers-error`, `favourite-on-site`: see mock-favorites.ts;
 * - `split-pack`, `catalog`, `pictures`, `nothing-installed`: see mock-packs.ts;
 * - `old-mysthud`: see mock-mods.ts; `files-error`: see mock-custom.ts;
 * - `no-packs`, `no-servers`: the API answers with an empty pack / server list;
 * - `notifications-error`: the notifications fail to load (bad response);
 * - `chat-error`, `chat-send-fails`, `chat-offline`: the channels fail to
 *   load; the first message is not sent (Retry works); polling fails;
 * - `chat-empty`, `chat-no-channels`: Global alone and quiet; no channels;
 * - `emotes-error`: the emote menu fails to load;
 * - `staff`: a moderator (may delete chat lines); `big-balances`: a huge wallet;
 * - `caption-custom`: the UI draws the window buttons over the page
 *   (Windows); `caption-overlay`: macOS's traffic lights over the app;
 * - `no-auto-update`: auto-update content is off;
 * - `legacy-dlc`: see mock-legacy.ts;
 * - `update-downloading`, `update-ready`: see mock-updates.ts;
 * - `nav-layout-404`, `nav-layout-saved`: see mock-shell.ts;
 * - `settings-on-site`: see mock-settings.ts; `notices-off`,
 *   `notices-blocked`, `notice-clicked`: see mock-notices.ts;
 * - `site-offline`, `site-sign-in`: see mock-site.ts;
 * - `offline`, `titan-down`, `nothing-saved`: see mock-connection.ts;
 * - `live-none`: no legend, raid or community goal runs (mock-live.ts);
 * - `portable`: the portable launcher (#961): its data folder and the
 *   launcher-links switch in Settings.
 */
const scenarios = new Set(
	typeof window === "undefined"
		? []
		: (new URLSearchParams(window.location.search).get("mock") ?? "")
				.split(",")
				.filter(Boolean)
);

const MB = 1024 * 1024;
const NOW = Math.floor(Date.now() / 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const settings: Settings = {
	autoUpdateContent: !scenarios.has("no-auto-update"),
	closeToTray: true,
	concurrency: 4,
	favorites: [
		{
			address: "203.0.113.10:27015",
			name: "Titan SEA #1 — MvM",
			serverId: "sea1",
		},
	],
	launchOptions: "-novid -high +exec autoexec",
	siteUrl: "https://titan.tf",
	tf2Path: null,
};

const packs = createMockPacks(scenarios);

let custom: CustomEntry[] = seedCustomEntries();
let account: Account | null = null;
const mockAccount = createMockMe(scenarios);

if (scenarios.has("signed-in") || scenarios.has("account-offline")) {
	account = mockAccount;
}

const TF2_NOT_FOUND =
	"Team Fortress 2 wasn't found. Choose its folder, then try again.";

/** Mirrors the Rust job registry: one operation per pack at a time. */
const running = new Set<string>();
const cancelled = new Set<string>();

/** Same shape as Rust command errors (`{ code, message }`). */
function mockError(code: string, message: string) {
	return Object.assign(new Error(message), { code });
}

/** Runs `work` as the pack's job (BUSY when one is running), like `begin_job`. */
async function withJob<T>(key: string, work: () => Promise<T>): Promise<T> {
	if (running.has(key)) {
		throw mockError(
			"BUSY",
			`Still busy with the ${key} pack. Wait for it to finish, then try again.`
		);
	}
	running.add(key);
	cancelled.delete(key);
	try {
		return await work();
	} finally {
		running.delete(key);
		cancelled.delete(key);
	}
}

async function simulateInstall(
	key: string,
	mode?: Commands["install_content_pack"]["args"]["mode"]
) {
	const pack = packs.find((p) => p.key === key);
	if (!pack?.remote) {
		throw mockError("NOT_FOUND", "That isn't there any more.");
	}
	pack.busy = true;
	let total = pack.remote.totalSize;
	if (mode === "repair") {
		total = 12 * MB;
	} else if (pack.status === "outdated" && mode !== "fresh") {
		total = 7 * MB;
	}
	const files =
		mode === "repair" ? 3 : Math.max(1, Math.round(pack.remote.fileCount / 10));
	const base = {
		bytesDone: 0,
		bytesPerSec: 0,
		bytesTotal: 0,
		filesDone: 0,
		filesTotal: 0,
		key,
		message: null,
	};
	emit("content://progress", { ...base, phase: "fetching" });
	await sleep(300);
	emit("content://progress", { ...base, phase: "planning" });
	await sleep(300);
	// Like Rust: a plain install of the current version finds nothing to
	// fetch; repair re-hashes and fresh downloads everything again.
	const plain = mode === undefined || mode === "install";
	if (plain && pack.local?.treeHash === pack.remote.treeHash) {
		pack.busy = false;
		emit("content://progress", { ...base, phase: "done" });
		return {
			downloadedBytes: 0,
			downloadedFiles: 0,
			key,
			moved: [],
			removedFiles: 0,
			reusedFiles: pack.remote.fileCount,
			turnedOff: [],
			upToDate: true,
			version: pack.remote.version,
		};
	}
	const steps = 40;
	for (let i = 1; i <= steps; i += 1) {
		if (cancelled.delete(key)) {
			pack.busy = false;
			emit("content://progress", { ...base, phase: "cancelled" });
			throw mockError("CANCELLED", "Cancelled.");
		}
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		await sleep(120);
		emit("content://progress", {
			...base,
			bytesDone: Math.round((total * i) / steps),
			bytesPerSec: 24 * MB,
			bytesTotal: total,
			filesDone: Math.round((files * i) / steps),
			filesTotal: files,
			phase: "downloading",
		});
	}
	emit("content://progress", { ...base, phase: "verifying" });
	await sleep(300);
	emit("content://progress", { ...base, phase: "installing" });
	await sleep(200);
	const turnedOff = mods.turnOff(key);
	pack.busy = false;
	pack.status = "installed";
	pack.local = {
		fileCount: pack.remote.fileCount,
		installedAt: Math.floor(Date.now() / 1000),
		size: pack.remote.totalSize,
		treeHash: pack.remote.treeHash,
		version: pack.remote.version,
	};
	emit("content://progress", {
		...base,
		bytesDone: total,
		bytesTotal: total,
		phase: "done",
	});
	return {
		downloadedBytes: total,
		downloadedFiles: files,
		key,
		moved: [],
		removedFiles: 0,
		reusedFiles: pack.remote.fileCount - files,
		turnedOff,
		upToDate: false,
		version: pack.remote.version,
	};
}

type Impl = {
	[K in CommandName]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"] | Promise<Commands[K]["result"]>;
};

const updater = createUpdaterMock(scenarios, emit, mockError);
const shell = createShellMock(scenarios);
const connection = createConnectionMock(scenarios, emit, mockError);
const bans = createBanMock(scenarios, mockError);
const onDisk = {
	custom: {
		get: () => custom,
		set: (next: CustomEntry[]) => {
			custom = next;
		},
	},
	fail: mockError,
	now: NOW,
	packs,
	scenarios,
	tf2NotFound: TF2_NOT_FOUND,
};
const installs = createCustomMock(onDisk);
const mods = createModsMock(onDisk);
const legacy = createLegacyMock(onDisk);
const signedIn = createAccountMock(scenarios, mockError, {
	account: () => account,
	signIn: () => {
		account = mockAccount;
		emit("auth://changed", true);
	},
	signOut: () => {
		account = null;
		emit("auth://changed", false);
	},
});

const servers = createFavoritesMock(scenarios, mockError, settings, emit);
const queue = createQueueMock({
	autoUpdate: () => settings.autoUpdateContent,
	emit,
	install: async (key) => await impl.install_content_pack({ key }),
	packs,
});

const impl: Impl = {
	...servers.commands,
	...createSettingsMock(scenarios, mockError, settings, emit).commands,
	...updater.commands,
	...installs,
	...legacy.commands,
	...mods.commands,
	...signedIn.commands,
	...shell.commands,
	...connection.commands,
	...createSiteMock(scenarios, emit, connection.reachable).commands,
	...queue.commands,
	content_progress: () => [],
	save_view: () => null,
	answer_age: ({ sixteen }) => {
		if (scenarios.delete("age-fails")) {
			throw mockError(
				"NETWORK",
				"Couldn't connect. Check your internet and try again."
			);
		}
		if (sixteen && account) {
			account = { ...account, age: { bracket: "16plus" } };
		} else {
			account = null;
		}
		emit("auth://changed", sixteen);
		return { signedOut: !sixteen };
	},
	app_info: () => ({
		arch: "x86_64",
		logDir: scenarios.has("portable")
			? "E:\\Titan Launcher\\data\\logs"
			: "~/.local/share/tf.titan.desktop/logs",
		platform: "browser",
		portable: scenarios.has("portable"),
		updaterConfigured: updater.status().configured,
		version: updater.status().currentVersion,
	}),
	backup_custom_folder: async (args) => {
		for (let i = 0; i <= 10; i += 1) {
			emit("custom://backup", {
				filesDone: i * 50,
				filesTotal: 500,
				restoring: false,
			});
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await sleep(80);
		}
		return {
			created: Math.floor(Date.now() / 1000),
			name: "custom-backup.zip",
			path:
				args.dest ??
				"~/.local/share/tf.titan.desktop/backups/custom-backup.zip",
			size: 61 * MB,
		};
	},
	cancel_all_content_operations: () => {
		for (const key of running) {
			cancelled.add(key);
		}
		return running.size;
	},
	cancel_content_operation: ({ key }) => {
		if (!running.has(key)) {
			return false;
		}
		cancelled.add(key);
		return true;
	},
	detect_game: () => mockGame(scenarios, settings.tf2Path, TF2_NOT_FOUND),
	get_account: () => {
		if (scenarios.has("account-offline")) {
			throw mockError(
				"NETWORK",
				"Couldn't connect. Check your internet and try again."
			);
		}
		return account && { ...account, ban: bans.current() };
	},
	install_content_pack: ({ key, mode }) => {
		if (!hasTf2(scenarios) && needsTf2(packs, key)) {
			throw mockError("TF2_NOT_FOUND", TF2_NOT_FOUND);
		}
		return withJob(key, async () => {
			const moved = key === "core" ? await moveSplitPack(packs, emit) : [];
			return { ...(await simulateInstall(key, mode)), moved };
		});
	},
	...createGameMock(scenarios, settings),
	list_backups: () => [
		{
			created: NOW - 86_400 * 3,
			name: "custom-1729000000.zip",
			path: "~/backups/custom-1729000000.zip",
			size: 58 * MB,
		},
	],
	live_events: () =>
		scenarios.has("live-none") ? noLiveEvents : mockLiveEvents,
	list_content_packs: () => ({
		collections: mockCollections(scenarios),
		freeSpace: 84 * 1024 * MB,
		offlineReason: connection.reason(),
		packs: scenarios.has("no-packs") ? [] : packs,
		tf2Found: hasTf2(scenarios),
	}),
	restore_custom_backup: () => ({
		files: 500,
		previous: "tf/titan_staging/pre-restore/1729000000",
	}),
	uninstall_content_pack: ({ key }) => {
		const pack = packs.find((p) => p.key === key);
		if (pack) {
			pack.local = null;
			pack.status = "not_installed";
		}
		return null;
	},
	validate_tf2_path: ({ path }) => ({
		customDir: `${path}/tf/custom`,
		gameDir: path,
		patchVersion: "9530000",
		source: "manual",
		tfDir: `${path}/tf`,
	}),
	verify_content_pack: ({ key }) =>
		withJob(key, async () => {
			const pack = packs.find((p) => p.key === key);
			const base = {
				bytesDone: 0,
				bytesPerSec: 0,
				bytesTotal: 0,
				filesDone: 0,
				filesTotal: 0,
				key,
				message: null,
			};
			emit("content://progress", { ...base, phase: "fetching" });
			await sleep(200);
			if (!pack?.local) {
				const message = "That pack isn't installed any more.";
				emit("content://progress", { ...base, message, phase: "failed" });
				throw mockError("NOT_FOUND", message);
			}
			const files = pack.local.fileCount;
			for (let i = 1; i <= 10; i += 1) {
				if (cancelled.has(key)) {
					emit("content://progress", { ...base, phase: "cancelled" });
					throw mockError("CANCELLED", "Cancelled.");
				}
				// biome-ignore lint/performance/noAwaitInLoops: sequential by design
				await sleep(60);
				emit("content://progress", {
					...base,
					bytesDone: Math.round((pack.local.size * i) / 10),
					bytesTotal: pack.local.size,
					filesDone: Math.round((files * i) / 10),
					filesTotal: files,
					phase: "verifying",
				});
			}
			emit("content://progress", { ...base, phase: "done" });
			const damaged = scenarios.has("pack-damaged");
			return {
				checked: files,
				corrupted: [],
				extra: [],
				key,
				missing: damaged ? ["materials/titan/logo.vtf"] : [],
				ok: !damaged,
			};
		}),
};

/**
 * Like Tauri IPC, results are serialized: the UI (and the query cache) never
 * shares objects with the mock's state, so in-place updates here can't
 * defeat React Query's structural sharing.
 */
export async function mockCall<K extends CommandName>(
	command: K,
	args: Commands[K]["args"]
): Promise<Commands[K]["result"]> {
	await sleep(120);
	connection.guard(command);
	bans.guard(command);
	const result = await (
		impl[command] as (
			a: Commands[K]["args"]
		) => Commands[K]["result"] | Promise<Commands[K]["result"]>
	)(args);
	return structuredClone(result);
}
