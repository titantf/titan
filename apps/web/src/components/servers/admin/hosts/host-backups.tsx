"use client";

import {
	formatBytes,
	HOST_BACKUP_NAME_MAX,
	type HostBackup,
	type HostBackupStatus,
	type HostChange,
} from "@hype/contracts/staff-server-hosts";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArchiveIcon, ArchiveRestoreIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

import { LoadError, SkeletonRows } from "../staff-list-parts";
import { hostApi, hostBackupsQuery, useRefreshHost } from "./host-queries";
import { RestoreDialog, type RestoreInput } from "./restore-dialog";
import { playersRefusal } from "./stop-reason";

const STATUS: Record<HostBackupStatus, { label: string; tone: Tone }> = {
	creating: { label: "Making", tone: "wait" },
	failed: { label: "Failed", tone: "bad" },
	fetching: { label: "Fetching", tone: "wait" },
	ready: { label: "Ready", tone: "good" },
	restoring: { label: "Restoring", tone: "wait" },
	uploading: { label: "Uploading", tone: "wait" },
};

type BackupChange =
	| { backup: HostBackup; input: RestoreInput; kind: "restore" }
	| { backup: HostBackup; kind: "delete" }
	| { kind: "create"; name: string };

/** Null for a new backup: its row in the list says how far it is. */
async function send(
	id: string,
	change: BackupChange
): Promise<HostChange | null> {
	if (change.kind === "create") {
		await api.post<HostBackup>(hostApi(id, "/backups"), { name: change.name });
		return null;
	}
	const path = hostApi(id, `/backups/${encodeURIComponent(change.backup.id)}`);
	return await (change.kind === "restore"
		? api.post<HostChange>(`${path}/restore`, change.input)
		: api.delete<HostChange>(path));
}

function doneText(change: BackupChange, pending: boolean): string {
	if (change.kind === "create") {
		return "Backup started";
	}
	const { name } = change.backup;
	if (change.kind === "restore") {
		return pending
			? `Restoring ${name}. This can take some minutes.`
			: `Restored ${name}`;
	}
	return pending ? `Deleting ${name}` : `Deleted ${name}`;
}

function BackupRow({
	backup,
	busy,
	canRoot,
	onDelete,
	onRestore,
}: {
	backup: HostBackup;
	busy: boolean;
	canRoot: boolean;
	onDelete: () => void;
	/** Opens the question; nothing is restored yet. */
	onRestore: () => void;
}) {
	const status = STATUS[backup.status];
	const ready = backup.status === "ready";
	const note = [
		backup.createdAt ? formatDateTime(backup.createdAt) : null,
		backup.sizeBytes > 0 ? formatBytes(backup.sizeBytes) : null,
	]
		.filter(Boolean)
		.join(" · ");
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-border/60 border-b py-2 last:border-b-0">
			<div className="min-w-0 flex-1 basis-48">
				<p className="break-all font-medium text-sm">{backup.name}</p>
				<p className="text-muted-foreground text-xs">{note}</p>
			</div>
			<StatusPill dot tone={status.tone}>
				{status.label}
			</StatusPill>
			{canRoot ? (
				<div className="flex items-center gap-1">
					<Button
						busy={busy}
						disabled={!ready}
						onClick={onRestore}
						size="sm"
						variant="outline"
					>
						<ArchiveRestoreIcon />
						Restore
					</Button>
					<ConfirmButton
						busy={busy}
						confirmLabel="Delete"
						description="This backup is gone for good."
						destructive
						label={`Delete ${backup.name}`}
						onConfirm={onDelete}
						size="icon-sm"
						title={`Delete ${backup.name}?`}
						variant="ghost"
					>
						<Trash2Icon />
					</ConfirmButton>
				</div>
			) : null}
		</li>
	);
}

/** Backups of the server's files: make one, and (root only) restore or delete. */
export function HostBackups({
	canRoot,
	canWrite,
	id,
}: {
	canRoot: boolean;
	canWrite: boolean;
	id: string;
}) {
	const [name, setName] = useState("");
	const [restoring, setRestoring] = useState<HostBackup | null>(null);
	const refresh = useRefreshHost(id);
	const backups = useQuery(hostBackupsQuery(id));
	const change = useMutation({
		mutationFn: (next: BackupChange) => send(id, next),
		onError: (error) => {
			toast.error(errorMessage(error, "The server did not make the change"));
			if (playersRefusal(error)) {
				refresh("status");
			}
		},
		onSuccess: (done, next) => {
			toast.success(doneText(next, done?.pending ?? false));
			if (next.kind === "create") {
				setName("");
			}
			if (next.kind === "restore") {
				setRestoring(null);
			}
			refresh("backups");
			refresh("status");
		},
	});
	let body = <SkeletonRows className="h-12 rounded-lg" count={3} />;
	if (backups.error && !backups.data) {
		body = (
			<LoadError
				error={backups.error}
				onRetry={() => backups.refetch()}
				title="Could not load the backups"
			/>
		);
	} else if (backups.data && backups.data.items.length === 0) {
		body = <EmptyState icon={ArchiveIcon} title="No backups yet" />;
	} else if (backups.data) {
		body = (
			<ul>
				{backups.data.items.map((backup) => (
					<BackupRow
						backup={backup}
						busy={change.isPending}
						canRoot={canWrite && canRoot}
						key={backup.id}
						onDelete={() => change.mutate({ backup, kind: "delete" })}
						onRestore={() => setRestoring(backup)}
					/>
				))}
			</ul>
		);
	}
	const clean = name.trim();
	return (
		<Panel aria-label="Backups" className="space-y-3">
			<PanelTitle
				hint={
					canRoot
						? "Restoring puts the server's files back the way they were."
						: "Only root can restore or delete a backup."
				}
				title="Backups"
			/>
			{canWrite ? (
				<form
					className="flex flex-wrap gap-2"
					onSubmit={(e) => {
						e.preventDefault();
						if (clean) {
							change.mutate({ kind: "create", name: clean });
						}
					}}
				>
					<Input
						aria-label="Backup name"
						className="min-w-0 flex-1 basis-48"
						maxLength={HOST_BACKUP_NAME_MAX}
						onChange={(e) => setName(e.target.value)}
						placeholder="Name, like before map update"
						value={name}
					/>
					<Button busy={change.isPending} disabled={!clean} type="submit">
						{change.isPending ? <Spinner /> : null}
						Make backup
					</Button>
				</form>
			) : null}
			{body}
			<RestoreDialog
				backup={restoring}
				busy={change.isPending}
				id={id}
				onClose={() => setRestoring(null)}
				onRestore={(input) => {
					if (restoring) {
						change.mutate({ backup: restoring, input, kind: "restore" });
					}
				}}
			/>
		</Panel>
	);
}
