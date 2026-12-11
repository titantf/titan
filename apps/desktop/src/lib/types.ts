// Mirrors of the Rust command payloads (src-tauri/src/**). camelCase on the
// wire via `#[serde(rename_all = "camelCase")]`.

export interface AppError {
	code: string;
	message: string;
}

export interface FavoriteServer {
	address: string;
	name: string;
}

export interface Settings {
	autoUpdateContent: boolean;
	closeToTray: boolean;
	concurrency: number;
	favorites: FavoriteServer[];
	launchOptions: string;
	siteUrl: string;
	tf2Path: string | null;
}

/** `siteUrl` is not patchable over IPC (sessions are bound to it). */
export type SettingsPatch = Partial<
	Omit<Settings, "favorites" | "siteUrl" | "tf2Path"> & {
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
	candidates: string[];
	error: string | null;
	install: Tf2Install | null;
	libraries: { hasTf2: boolean; path: string }[];
	platform: string;
	steamRoots: string[];
}

export interface PackSummary {
	description: string;
	fileCount: number;
	key: string;
	name: string;
	publishedAt: string;
	totalSize: number;
	treeHash: string;
	version: string;
}

export type PackStatus =
	| "not_installed"
	| "installed"
	| "outdated"
	| "disabled"
	| "removed";

export interface PackView {
	busy: boolean;
	description: string;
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
}

export interface ContentOverview {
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
}

export interface InstallReport {
	downloadedBytes: number;
	downloadedFiles: number;
	key: string;
	removedFiles: number;
	reusedFiles: number;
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

export type ContentType =
	| "titan_pack"
	| "hud"
	| "hitsound"
	| "map"
	| "skin"
	| "sound"
	| "config"
	| "other";

export interface CustomEntry {
	chunks: string[];
	conflicts: number;
	contentType: ContentType;
	enabled: boolean;
	fileCount: number;
	kind: "folder" | "vpk" | "file";
	modified: number | null;
	name: string;
	size: number;
}

export interface CustomOverview {
	conflictCount: number;
	conflicts: { entries: string[]; path: string }[];
	customDir: string;
	disabledDir: string;
	entries: CustomEntry[];
	totalSize: number;
}

export interface BackupInfo {
	created: number;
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
	countryId: string;
	featured: boolean;
	id: string;
	live: boolean;
	region: string;
	serverId: string;
	state: {
		bots: number;
		hostname: string;
		locked: boolean;
		map: string;
		mapName: string;
		players: number;
		slots: number;
		status: string;
	} | null;
	tags: string[];
}

export interface Account {
	balances: Record<string, number>;
	level: unknown;
	plus: boolean;
	unreadNotifications: number;
	user: {
		id: string;
		image: string | null;
		name: string;
		role: string;
		steamId: string | null;
	};
}

export interface NotificationItem {
	category: string;
	createdAt: string;
	id: string;
	message: string;
	read: boolean;
	title: string;
}

export interface AppInfo {
	arch: string;
	logDir: string | null;
	platform: string;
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
};

/** Every command the UI invokes, with its args and result. */
export interface Commands {
	app_info: { args: undefined; result: AppInfo };
	backup_custom_folder: {
		args: { dest?: string | null; includeTitanPacks?: boolean };
		result: BackupInfo;
	};
	cancel_content_operation: { args: { key: string }; result: boolean };
	check_for_update: { args: undefined; result: UpdateStatus };
	connect_server: { args: { address: string }; result: null };
	delete_custom_entry: {
		args: { enabled: boolean; name: string };
		result: null;
	};
	detect_game: { args: undefined; result: GameStatus };
	get_account: { args: undefined; result: Account | null };
	get_notifications: { args: undefined; result: NotificationItem[] };
	get_settings: { args: undefined; result: Settings };
	install_content_pack: {
		args: { key: string; mode?: "install" | "repair" };
		result: InstallReport;
	};
	install_update: { args: undefined; result: null };
	launch_tf2: { args: undefined; result: null };
	list_backups: { args: undefined; result: BackupInfo[] };
	list_content_packs: { args: undefined; result: ContentOverview };
	list_custom_entries: { args: undefined; result: CustomOverview };
	list_servers: { args: undefined; result: Server[] };
	open_custom_folder: {
		args: { enabled?: boolean; name?: string | null };
		result: null;
	};
	open_logs_dir: { args: undefined; result: null };
	quit_app: { args: undefined; result: null };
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
		result: { files: number; previous: string | null };
	};
	set_custom_entry_enabled: {
		args: { enabled: boolean; name: string };
		result: null;
	};
	sign_out: { args: undefined; result: null };
	start_sign_in: { args: undefined; result: null };
	toggle_favorite: {
		args: { address: string; name: string };
		result: FavoriteServer[];
	};
	uninstall_content_pack: { args: { key: string }; result: null };
	update_settings: { args: { patch: SettingsPatch }; result: Settings };
	update_status: { args: undefined; result: UpdateStatus };
	validate_tf2_path: { args: { path: string }; result: Tf2Install };
	verify_content_pack: { args: { key: string }; result: VerifyReport };
}

export type CommandName = keyof Commands;

/** Events emitted from Rust. */
export interface Events {
	"auth://changed": boolean;
	"auth://error": string;
	"content://progress": ProgressEvent;
	"custom://backup": BackupProgress;
	"updater://status": UpdateStatus;
}
