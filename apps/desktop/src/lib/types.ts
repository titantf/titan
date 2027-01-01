// Mirrors of the Rust command payloads (src-tauri/src/**), camelCase on the wire.
// Chat and session payloads come from the site API as they are: its contracts.

import type { AgeStatus } from "@hype/contracts/age";
import type {
	ChannelList,
	MessagesResponse,
	OpenChannelResponse,
	PostMessageResponse,
} from "@hype/contracts/chat";
import type { MeBan, SessionItem } from "@hype/contracts/core";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { NavLayout } from "@hype/contracts/nav-layout";
import type { ContributorMark } from "@hype/contracts/player-marks";

import type { ContentCollection } from "./collection-types";
import type { ConnectionCommands, ConnectionEvents } from "./connection";
import type { PackFile } from "./files-tree";
import type { GameCommands } from "./game-run";
import type { GameSettingsCommands } from "./game-settings";
import type { GamebananaCommands } from "./gamebanana";
import type { HudCommands } from "./huds";
import type { QueueCommands, QueueEvents } from "./install-queue";
import type { CustomOverview, InstallCommands } from "./installs";
import type { KeyPriceCommands } from "./key-price";
import type { LiveCommands } from "./live-events";
import type { SpeedCommands } from "./network-speed";
import type { NoticeCommands, NoticeEvents } from "./notice-settings";
import type { ServerPing } from "./pings";
import type { SoundCommands } from "./sounds";
import type { LegacyCleanup, LegacyScan } from "./types-legacy";
import type { SiteEvents, SiteViewCommands } from "./types-site";

export type { ContentType, CustomEntry, CustomOverview } from "./installs";
export type { NotificationItem } from "./notice-settings";
export type { LegacyCleanup, LegacyEntry, LegacyScan } from "./types-legacy";
export type { SiteArea } from "./types-site";

export interface AppError {
	code: string;
	/** The technical text, when `message` leaves it out. */
	detail?: string;
	message: string;
}

/**
 * `get_nav_layout` / `save_nav_layout` (src-tauri/src/nav_layout.rs): `deployed` false while the API has no
 * `/me/nav-layout` route; `launcher` is the layout saved on the account, read again with `parseNavLayout`.
 */
export interface NavLayoutSync {
	deployed: boolean;
	launcher: unknown;
}

export interface FavoriteServer {
	/** What `steam://connect/` dials (see `connectTarget` in servers.ts). */
	address: string;
	name: string;
	/** The API's `serverId`; empty for favourites saved before it was kept. */
	serverId: string;
}

/** A setting this PC may have a value of its own for (account_settings.rs). */
export type PcSetting = "autoUpdateContent" | "launchOptions";

export interface Settings {
	/** The account's name for the theme (`themeOf`); none until one is picked. */
	appearance?: string;
	autoUpdateContent: boolean;
	closeToTray: boolean;
	concurrency: number;
	favorites: FavoriteServer[];
	/** The `serverId` Idle mode last started on, or "auto" (#1211, #1691); set by `start_idle` only. */
	idleServer?: string;
	launchOptions: string;
	/** Portable launcher only (#961): opens `titan-desktop://` links. Off by default. */
	linkHandler?: boolean;
	siteUrl: string;
	tf2Path: string | null;
	/** Settings kept on this PC; the others follow the signed-in account. */
	thisPcOnly?: PcSetting[];
	/** Portable launcher only: shows Windows notifications (#1532). */
	windowsNotifications?: boolean;
}

/** `siteUrl` is not patchable over IPC (sessions are bound to it). */
export type SettingsPatch = Partial<
	Omit<Settings, "favorites" | "idleServer" | "siteUrl" | "tf2Path"> & {
		/** The theme from before it was a setting: used only while there is none. */
		localAppearance: string;
		tf2Path: string | null;
	}
>;

export interface Tf2Install {
	customDir: string;
	gameDir: string;
	patchVersion: string | null;
	source: "auto" | "manual";
	tfDir: string;
}

export interface GameStatus {
	/** The Wine bottle the TF2 in use is in, in words (macOS). */
	bottle: string | null;
	/** Every TF2 found, each with its Wine bottle (macOS). */
	candidates: { bottle: string | null; path: string }[];
	error: string | null;
	install: Tf2Install | null;
	libraries: { hasTf2: boolean; path: string }[];
	/** Where the folder picker opens: the bottles folder (macOS). */
	pickFrom: string | null;
	platform: string;
	steamRoots: string[];
}

export interface PackSummary {
	description: string;
	fileCount: number;
	key: string;
	name: string;
	publishedAt: string;
	/** `pictures`: goes to a folder in the player's Pictures, not into TF2. */
	target: PackTarget;
	totalSize: number;
	treeHash: string;
	version: string;
}

export type PackTarget = "tf" | "pictures";

export type PackStatus =
	"not_installed" | "installed" | "outdated" | "disabled" | "removed";

export interface PackView {
	busy: boolean;
	description: string;
	/** Pictures packs: the folder they are in, or would go to. */
	folder: string | null;
	key: string;
	local: {
		fileCount: number;
		installedAt: number;
		size: number;
		treeHash: string;
		version: string;
	} | null;
	name: string;
	remote: PackSummary | null;
	status: PackStatus;
	target: PackTarget;
}

export interface ContentOverview {
	collections: ContentCollection[];
	freeSpace: number | null;
	offlineReason: string | null;
	packs: PackView[];
	tf2Found: boolean;
}

export type Phase =
	| "fetching"
	| "planning"
	| "staging"
	| "downloading"
	| "verifying"
	| "installing"
	| "done"
	| "cancelled"
	| "failed";

export interface ProgressEvent {
	bytesDone: number;
	bytesPerSec: number;
	bytesTotal: number;
	filesDone: number;
	filesTotal: number;
	key: string;
	message: string | null;
	phase: Phase;
	/** Airport code of the data centre the files come from ("SIN"). */
	servedFrom?: string | null;
}

export interface InstallReport {
	downloadedBytes: number;
	downloadedFiles: number;
	key: string;
	/** Packs that took over files this update dropped. */
	moved: { key: string; name: string }[];
	removedFiles: number;
	reusedFiles: number;
	/** Edited files that this version replaced, now in `#your-edits`. */
	savedEdits?: number;
	/** `tf/custom` entries that clashed with this HUD, now turned off. */
	turnedOff: string[];
	upToDate: boolean;
	version: string;
}

export interface VerifyReport {
	checked: number;
	corrupted: string[];
	extra: string[];
	key: string;
	missing: string[];
	ok: boolean;
}

export interface BackupInfo {
	created: number;
	/** What a new backup had to leave out: a restore refuses these names. */
	leftOut: string[];
	name: string;
	path: string;
	size: number;
}

export interface BackupProgress {
	filesDone: number;
	filesTotal: number;
	restoring: boolean;
}

export interface Server {
	address: string;
	alias: string;
	/** The site's `steam://connect/` link, with a numeric address. */
	connectUrl?: string;
	countryId: string;
	/** Runs today's daily raid gamemode (Home's raid card joins it). */
	dailyRaid?: boolean;
	featured: boolean;
	/** Hosting provider from the API, e.g. "Azure". */
	host: string;
	id: string;
	live: boolean;
	region: string;
	/** Region title from the API, e.g. "Southeast Asia (Singapore)". */
	regionName: string;
	serverId: string;
	state: {
		bots: number;
		/** Players still loading in; not part of `players`. */
		connecting?: number;
		hostname: string;
		locked: boolean;
		map: string;
		/** The map's picture from the maps database; absent when none. */
		mapCover?: string;
		mapName: string;
		players: number;
		/** The last free slots, kept for Titan+ and staff. */
		reserved?: number;
		slots: number;
		status: string;
	} | null;
	tags: string[];
}

export interface Account {
	/** The 16+ question: no `bracket` before an answer; null from an older server. */
	age?: Pick<AgeStatus, "bracket"> | null;
	balances: Record<string, number>;
	/** The ban that locks the account out (#835); null or absent without one. */
	ban?: MeBan | null;
	/** The Contributor mark (#766); absent without one. */
	contributor?: ContributorMark | null;
	/** Worn hat, frame, backdrop (#1604) and site theme (#1784); absent without any or from an older server. */
	flair?: FlairLoadout | null;
	level: number;
	/** 0 to 1 inside the level; null from an older server. */
	levelProgress?: number | null;
	/** The game server being played on (#758); null or absent when not in a game. */
	playing?: { address: string; country: string; server: string } | null;
	/** Titan+, and true for all staff: `hasOwnPlus` (account-role.ts) tells them apart. */
	plus: boolean;
	profile?: { plusUntil?: string | null } | null;
	/** The titan.tf account's zone (#960); null, "" or absent: this computer's. */
	timezone?: string | null;
	/**
	 * Staff only (#484): the role itself, because `user.role` is "user" until
	 * the second step is done; null or absent for a player.
	 */
	twoStep?: { role: string } | null;
	unreadNotifications: number;
	user: {
		id: string;
		image: string | null;
		name: string;
		role: string;
		steamId: string | null;
	};
}

/** `GET /api/core/sessions` (`list_sessions`). */
export interface SessionList {
	items: SessionItem[];
	recommendedMax: number;
}

/**
 * How the window frame is drawn (`window_chrome`): `custom` = the UI draws the window buttons over the page
 * (Windows, #710), `overlay` = macOS's traffic lights over the app, `native` = the platform's own title bar
 * (Linux), `tinted` = the Windows 11 caption painted in the app's colours (only when forced with TITAN_CAPTION).
 */
export type CaptionMode = "tinted" | "custom" | "overlay" | "native";

export interface AppInfo {
	arch: string;
	logDir: string | null;
	platform: string;
	/** Runs from its own folder with a `portable` file next to it (#961). */
	portable: boolean;
	updaterConfigured: boolean;
	version: string;
}

/** Where the background updater is (`update_status`, `updater://status`). */
export type UpdatePhase =
	| { phase: "idle" }
	| { phase: "checking" }
	| { phase: "upToDate" }
	| {
			downloaded: number;
			phase: "downloading";
			total: number | null;
			version: string;
	  }
	| { notes: string | null; phase: "ready"; version: string }
	| { message: string; phase: "error" };

export type UpdateStatus = UpdatePhase & {
	/** False in builds without an update key (dev builds). */
	configured: boolean;
	currentVersion: string;
	/** "Later" on the prompt, until the next start. */
	later: boolean;
};

/** Every command the UI invokes, with its args and result. */
export interface Commands
	extends ConnectionCommands,
		GameCommands,
		GameSettingsCommands,
		GamebananaCommands,
		HudCommands,
		InstallCommands,
		KeyPriceCommands,
		LiveCommands,
		NoticeCommands,
		QueueCommands,
		SiteViewCommands,
		SoundCommands,
		SpeedCommands {
	/** `signedOut`: the answer was "under 16". */
	answer_age: { args: { sixteen: boolean }; result: { signedOut: boolean } };
	app_info: { args: undefined; result: AppInfo };
	backup_custom_folder: {
		args: { dest?: string | null; includeTitanPacks?: boolean };
		result: BackupInfo;
	};
	/** Cancels every running pack install, repair or verify; how many ran. */
	cancel_all_content_operations: { args: undefined; result: number };
	cancel_content_operation: { args: { key: string }; result: boolean };
	cancel_sign_in: { args: undefined; result: null };
	chat_channels: { args: undefined; result: ChannelList };
	/** Staff only (the server checks the role). */
	chat_delete: { args: { id: string }; result: { ok: boolean } };
	chat_messages: {
		args: {
			after?: string | null;
			before?: string | null;
			channel: string;
			eventsAfter?: string | null;
		};
		result: MessagesResponse;
	};
	chat_open: { args: { channel: string }; result: OpenChannelResponse };
	/** `key`: Idempotency-Key (UUID v4), the same on a retry of one message. */
	chat_send: {
		args: { channel: string; key: string; message: string };
		result: PostMessageResponse;
	};
	check_for_update: { args: undefined; result: UpdateStatus };
	connect_server: { args: { address: string }; result: null };
	delete_custom_entry: {
		args: { enabled: boolean; name: string };
		result: null;
	};
	detect_game: { args: undefined; result: GameStatus };
	dismiss_update: { args: undefined; result: UpdateStatus };
	get_account: { args: undefined; result: Account | null };
	/** The sidebar layout saved on the account (`deployed: false` while the API has no route). */
	get_nav_layout: { args: undefined; result: NavLayoutSync };
	get_settings: { args: undefined; result: Settings };
	install_content_pack: {
		args: { key: string; mode?: "install" | "repair" | "fresh" };
		result: InstallReport;
	};
	install_update: { args: undefined; result: null };
	list_backups: { args: undefined; result: BackupInfo[] };
	list_content_packs: { args: undefined; result: ContentOverview };
	list_custom_entries: { args: undefined; result: CustomOverview };
	list_pack_files: { args: { key: string }; result: PackFile[] };
	list_servers: { args: undefined; result: Server[] };
	list_sessions: { args: undefined; result: SessionList };
	open_custom_folder: {
		args: { enabled?: boolean; name?: string | null };
		result: null;
	};
	/** The web inspector; development builds only. */
	open_devtools: { args: undefined; result: null };
	/** An http(s) link in the system browser. */
	open_link: { args: { url: string }; result: null };
	open_logs_dir: { args: undefined; result: null };
	/** An installed Pictures pack's folder. */
	open_pictures_folder: { args: { key: string }; result: null };
	/** Opens a titan.tf page (`/notifications`) in the system browser. */
	open_site: { args: { path: string }; result: null };
	ping_servers: { args: { addresses: string[] }; result: ServerPing[] };
	quit_app: { args: undefined; result: null };
	remove_legacy_content: { args: { names: string[] }; result: LegacyCleanup };
	report_client_error: {
		args: {
			report: {
				message: string;
				name?: string | null;
				requestId?: string | null;
				route?: string | null;
				stack?: string | null;
			};
		};
		result: null;
	};
	restore_custom_backup: {
		args: { path: string };
		result: { files: number; previous: string[] };
	};
	restore_legacy_content: {
		args: { backup: string };
		result: { restored: string[] };
	};
	revoke_other_sessions: { args: undefined; result: number };
	/** `current`: this device's own session was signed out. */
	revoke_session: { args: { id: string }; result: { current: boolean } };
	save_nav_layout: { args: { layout: NavLayout }; result: NavLayoutSync };
	scan_legacy_content: { args: undefined; result: LegacyScan };
	set_custom_entry_enabled: {
		args: { enabled: boolean; name: string };
		result: null;
	};
	set_window_chrome: {
		args: { caption: string; dark: boolean; system: boolean };
		result: null;
	};
	/** The settings once the account was asked (offline: the copy here). */
	settings_ready: { args: undefined; result: Settings };
	sign_out: { args: undefined; result: null };
	snap_layouts: { args: undefined; result: boolean };
	start_sign_in: { args: undefined; result: null };
	take_sign_in_error: { args: undefined; result: string | null };
	toggle_favorite: {
		args: { address: string; name: string; serverId?: string };
		result: FavoriteServer[];
	};
	uninstall_content_pack: { args: { key: string }; result: null };
	update_settings: { args: { patch: SettingsPatch }; result: Settings };
	update_status: { args: undefined; result: UpdateStatus };
	validate_tf2_path: { args: { path: string }; result: Tf2Install };
	verify_content_pack: { args: { key: string }; result: VerifyReport };
	window_chrome: { args: undefined; result: CaptionMode };
}

export type CommandName = keyof Commands;

/** Events emitted from Rust. */
export interface Events
	extends ConnectionEvents,
		NoticeEvents,
		QueueEvents,
		SiteEvents {
	"auth://changed": boolean;
	/** A sign-in didn't work: `take_sign_in_error` has the reason. */
	"auth://error": null;
	"content://progress": ProgressEvent;
	"custom://backup": BackupProgress | null;
	/** Saved favourites changed outside a toggle (repaired from the server list). */
	"favorites://changed": FavoriteServer[];
	/** A join or start went wrong after the click was answered (join.rs). */
	"launcher://problem": string;
	/** Settings changed on the titan.tf account. */
	"settings://changed": Settings;
	"updater://status": UpdateStatus;
}
