import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@hype/ui/components/alert-dialog";
import { Button } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";
import { ArchiveIcon, ArchiveRestoreIcon } from "lucide-react";

import { backupText, restoreText, useBackupRun } from "../lib/backup-run";
import { keys, useCommand } from "../lib/queries";
import { pickZip } from "../lib/tauri";
import { ConfirmAction } from "./confirm-action";

/** Back up or restore the custom folders, with progress (the Installations page header). */
export function BackupBar({ unavailable }: { unavailable: boolean }) {
	const progress = useBackupRun();
	const backup = useCommand("backup_custom_folder", [], {
		success: backupText,
	});
	const restore = useCommand(
		"restore_custom_backup",
		[keys.custom, keys.content],
		{ success: restoreText }
	);
	const busy = progress !== null || backup.isPending || restore.isPending;

	const onBackup = async () => {
		const dest = await pickZip(true);
		if (dest) {
			backup.mutate({ dest, includeTitanPacks: false });
		}
	};
	const onRestore = async () => {
		const path = await pickZip(false);
		if (path) {
			restore.mutate({ path });
		}
	};

	return (
		<div className="flex items-center gap-2">
			{progress ? (
				<div className="w-40">
					<Progress
						aria-label={
							progress.restoring ? "Restore progress" : "Backup progress"
						}
						value={
							progress.filesTotal
								? (progress.filesDone / progress.filesTotal) * 100
								: null
						}
					/>
				</div>
			) : null}
			<Button
				disabled={busy || unavailable}
				onClick={onBackup}
				variant="outline"
			>
				<ArchiveIcon data-icon="inline-start" />
				Back up
			</Button>
			<AlertDialog>
				<AlertDialogTrigger
					render={<Button disabled={busy || unavailable} variant="outline" />}
				>
					<ArchiveRestoreIcon data-icon="inline-start" />
					Restore
				</AlertDialogTrigger>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Restore a backup?</AlertDialogTitle>
						<AlertDialogDescription>
							Your current custom and custom_disabled folders are replaced by
							the backup; installed Titan packs stay as they are. The replaced
							folders are kept in tf/titan_staging/pre-restore (the three most
							recent restores). If one of them is a link to another drive, its
							old files are kept in titan_staging beside the folder it leads to.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<ConfirmAction onClick={onRestore}>Choose backup…</ConfirmAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
