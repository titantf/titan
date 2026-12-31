// Browser mock of the custom folder's backups (src-tauri/src/custom/backup.rs).
import type { Commands, Events } from "./types";

type BackupCommand =
	| "backup_custom_folder"
	| "list_backups"
	| "restore_custom_backup";

type BackupCommands = {
	[K in BackupCommand]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"] | Promise<Commands[K]["result"]>;
};

const MB = 1024 * 1024;
const NOW = Math.floor(Date.now() / 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createBackupsMock(
	emit: <E extends keyof Events>(event: E, payload: Events[E]) => void
): BackupCommands {
	return {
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
			emit("custom://backup", null);
			return {
				created: Math.floor(Date.now() / 1000),
				leftOut: [],
				name: "custom-backup.zip",
				path:
					args.dest ??
					"~/.local/share/tf.titan.desktop/backups/custom-backup.zip",
				size: 61 * MB,
			};
		},
		list_backups: () => [
			{
				created: NOW - 86_400 * 3,
				leftOut: [],
				name: "custom-1729000000.zip",
				path: "~/backups/custom-1729000000.zip",
				size: 58 * MB,
			},
		],
		restore_custom_backup: () => ({
			files: 500,
			previous: ["tf/titan_staging/pre-restore/1729000000"],
		}),
	};
}
