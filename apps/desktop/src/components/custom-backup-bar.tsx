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
import { useCallback, useState } from "react";

import { formatBytes, formatNumber } from "../lib/format";
import { keys, useCommand, useEvent } from "../lib/queries";
import { pickZip } from "../lib/tauri";
import type { BackupProgress } from "../lib/types";
import { ConfirmAction } from "./confirm-action";

const SHOWN = 5;

/** The files and folders whose names a restore refuses. */
function leftOut(names: readonly string[]): string {
	if (names.length === 0) {
		return "";
	}
	const more = names.length - SHOWN;
	return ` Also left out, because their names can't be restored: ${names.slice(0, SHOWN).join(", ")}${more > 0 ? ` and ${formatNumber(more)} more` : ""}.`;
}

/** Back up or restore the custom folders, with progress (the Installations page header). */
export function BackupBar({ unavailable }: { unavailable: boolean }) {
	const [progress, setProgress] = useState<BackupProgress | null>(null);
	const onProgress = useCallback((p: BackupProgress) => setProgress(p), []);
	useEvent("custom://backup", onProgress);
	const backup = useCommand("backup_custom_folder", [], {
		success: (b) =>
			`Backup saved: ${b.path} (${formatBytes(b.size)}). Titan's own packs are left out, with any files you edited in them.${leftOut(b.leftOut)}`,
	});
	const restore = useCommand(
		"restore_custom_backup",
		[keys.custom, keys.content],
		{
			success: (r) =>
				`Restored ${formatNumber(r.files)} files${r.previous.length > 0 ? `. Previous folders kept in ${r.previous.join(" and ")}` : ""}`,
		}
	);
	const busy = backup.isPending || restore.isPending;
	const restoring = restore.isPending;

	const onBackup = async () => {
		const dest = await pickZip(true);
		if (dest) {
			backup.mutate(
				{ dest, includeTitanPacks: false },
				{ onSettled: () => setProgress(null) }
			);
		}
	};
	const onRestore = async () => {
		const path = await pickZip(false);
		if (path) {
			restore.mutate({ path }, { onSettled: () => setProgress(null) });
		}
	};

	return (
		<div className="flex items-center gap-2">
			{busy && progress ? (
				<div className="w-40">
					<Progress
						aria-label={restoring ? "Restore progress" : "Backup progress"}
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
