// One content pack on the Content page: status, versions, the install,
// verify, repair and uninstall actions and its live progress.
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@hype/ui/components/alert-dialog";
import { Button } from "@hype/ui/components/button";
import { PackIcon, packTeam } from "@hype/ui/components/pack-icon";
import { Progress } from "@hype/ui/components/progress";
import {
	DownloadIcon,
	RefreshCwIcon,
	ShieldCheckIcon,
	Trash2Icon,
	WrenchIcon,
	XIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import { useState } from "react";
import { toast } from "sonner";

import { packMenuItems } from "../lib/element-menus";
import { formatBytes, formatNumber, timeAgo } from "../lib/format";
import {
	clearContentProgress,
	isActivePhase,
	keys,
	useCommand,
} from "../lib/queries";
import { errorCode } from "../lib/tauri";
import type { PackStatus, PackView, ProgressEvent } from "../lib/types";
import { menuKeys, useContextMenu } from "./context-menu";

const STATUS: Record<PackStatus, { className: string; label: string }> = {
	disabled: { className: "bg-muted text-muted-foreground", label: "Disabled" },
	installed: { className: "bg-success/15 text-success", label: "Up to date" },
	not_installed: {
		className: "bg-muted text-muted-foreground",
		label: "Not installed",
	},
	outdated: {
		className: "bg-brand text-brand-foreground",
		label: "Update available",
	},
	removed: {
		className: "bg-destructive/15 text-destructive",
		label: "No longer offered",
	},
};

/** Progress bars fill in the pack's team colour, or the brand colour for others. */
const LAUNCHER_TEAMS = new Set(["blu", "grn", "red", "ylw", "ink"]);
const packFill = (key: string) => {
	const team = packTeam(key);
	return LAUNCHER_TEAMS.has(team) ? `var(--ln-${team})` : "var(--brand)";
};

const PHASE_LABEL: Record<ProgressEvent["phase"], string> = {
	cancelled: "Cancelled",
	done: "Done",
	downloading: "Downloading",
	failed: "Failed",
	fetching: "Fetching manifest",
	installing: "Installing",
	planning: "Comparing files",
	staging: "Reusing unchanged files",
	verifying: "Verifying",
};

function ProgressRow({ event, name }: { event: ProgressEvent; name: string }) {
	const percent =
		event.bytesTotal > 0 ? (event.bytesDone / event.bytesTotal) * 100 : null;
	return (
		<div className="space-y-1.5">
			<div className="flex justify-between font-mono text-muted-foreground text-xs tabular-nums">
				<span>
					{PHASE_LABEL[event.phase]}
					{event.filesTotal > 0
						? ` · ${event.filesDone}/${event.filesTotal} files`
						: ""}
				</span>
				<span>
					{event.bytesTotal > 0
						? `${formatBytes(event.bytesDone)} / ${formatBytes(event.bytesTotal)}`
						: ""}
					{event.bytesPerSec > 0 && event.phase === "downloading"
						? ` · ${formatBytes(event.bytesPerSec)}/s`
						: ""}
				</span>
			</div>
			<Progress
				aria-label={`${name}: ${PHASE_LABEL[event.phase]}`}
				value={percent}
			/>
		</div>
	);
}

function PackMeta({ pack }: { pack: PackView }) {
	const { local, remote } = pack;
	return (
		<dl className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1 font-mono text-muted-foreground text-xs tabular-nums">
			{remote ? (
				<div>
					<dt className="inline">latest </dt>
					<dd className="inline text-foreground">{remote.version}</dd>
				</div>
			) : null}
			{local ? (
				<div>
					<dt className="inline">installed </dt>
					<dd className="inline text-foreground">{local.version}</dd>
				</div>
			) : null}
			<div>
				<dt className="sr-only">size </dt>
				<dd className="inline">
					{formatBytes(remote?.totalSize ?? local?.size ?? 0)} ·{" "}
					{formatNumber(remote?.fileCount ?? local?.fileCount ?? 0)} files
				</dd>
			</div>
			{local ? (
				<div>
					<dt className="inline">updated </dt>
					<dd className="inline">{timeAgo(local.installedAt)}</dd>
				</div>
			) : null}
		</dl>
	);
}

/** A pack the backend reports busy or whose last progress event is running. */
export const isPackRunning = (pack: PackView, progress?: ProgressEvent) =>
	pack.busy || isActivePhase(progress?.phase);

export function PackRow({
	pack,
	progress,
	tf2Found,
}: {
	pack: PackView;
	progress?: ProgressEvent;
	tf2Found: boolean;
}) {
	const invalidate = [keys.content, keys.custom];
	// A failed command must never leave the row locked on stale progress
	// (BUSY means another operation on this pack owns the progress).
	const unlock = (error: unknown) => {
		if (errorCode(error) !== "BUSY") {
			clearContentProgress(pack.key);
		}
	};
	const install = useCommand("install_content_pack", invalidate, {
		error: unlock,
		success: (r) =>
			r.upToDate
				? `${pack.name} is already up to date`
				: `${pack.name} ${r.version} installed (${formatBytes(r.downloadedBytes)} downloaded, ${r.reusedFiles} files reused)`,
	});
	const verify = useCommand("verify_content_pack", [], {
		error: unlock,
		success: (r) =>
			r.ok ? `${pack.name}: all ${r.checked} files verified` : null,
	});
	const uninstall = useCommand("uninstall_content_pack", invalidate, {
		success: () => `${pack.name} uninstalled`,
	});
	const cancel = useCommand("cancel_content_operation", [keys.content], {
		success: (cancelled) => {
			// Nothing was running (stale progress): unlock the row.
			if (!cancelled) {
				clearContentProgress(pack.key);
			}
			return null;
		},
	});

	const openFolder = useCommand("open_custom_folder");
	const menuFor = useContextMenu();
	// Controlled so the right-click menu's Uninstall asks the same question.
	const [confirming, setConfirming] = useState(false);

	const running =
		isPackRunning(pack, progress) || install.isPending || verify.isPending;
	const status = STATUS[pack.status];
	const { remote } = pack;
	const canFetch = Boolean(remote) && tf2Found;
	const installed = pack.local !== null;

	const onVerify = () =>
		verify.mutate(
			{ key: pack.key },
			{
				onSuccess: (r) => {
					if (!r.ok) {
						toast.warning(
							`${pack.name}: ${r.missing.length} missing, ${r.corrupted.length} corrupted. Run Repair.`
						);
					}
				},
			}
		);

	const menuItems = () =>
		packMenuItems(
			pack,
			{
				cancel: () => cancel.mutate({ key: pack.key }),
				install: () => install.mutate({ key: pack.key }),
				openFolder: () =>
					openFolder.mutate({
						enabled: pack.status !== "disabled",
						name: `titan-${pack.key}`,
					}),
				uninstall: () => setConfirming(true),
				verify: onVerify,
			},
			{ running, tf2Found }
		);

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: only adds the right-click menu; every action is also a button in the row
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: same
		<div
			className="ln-pack rounded-2xl bg-card p-4"
			onContextMenu={menuFor(menuItems, pack.name)}
			onKeyDown={menuKeys(menuItems)}
			style={
				{
					"--ln-team-fill": packFill(pack.key),
				} as CSSProperties
			}
		>
			<div className="flex items-start gap-4">
				<PackIcon name={pack.name} pack={pack.key} />
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
						<h3 className="font-display font-extrabold text-lg uppercase leading-tight tracking-tight">
							{pack.name}
						</h3>
						<span
							className={`rounded-full px-2.5 py-0.5 font-semibold text-xs ${status.className}`}
						>
							{status.label}
						</span>
					</div>
					{pack.description ? (
						<p className="mt-1 text-muted-foreground text-sm">
							{pack.description}
						</p>
					) : null}
					<PackMeta pack={pack} />
				</div>
				<div className="flex shrink-0 gap-2">
					{running ? (
						<Button
							onClick={() => cancel.mutate({ key: pack.key })}
							variant="outline"
						>
							<XIcon data-icon="inline-start" />
							Cancel
						</Button>
					) : (
						<>
							{installed ? (
								<>
									<Button
										aria-label="Verify files"
										disabled={!canFetch}
										onClick={onVerify}
										size="icon"
										title="Verify"
										variant="ghost"
									>
										<ShieldCheckIcon />
									</Button>
									<Button
										aria-label="Repair"
										disabled={!canFetch}
										onClick={() =>
											install.mutate({ key: pack.key, mode: "repair" })
										}
										size="icon"
										title="Repair"
										variant="ghost"
									>
										<WrenchIcon />
									</Button>
									<AlertDialog onOpenChange={setConfirming} open={confirming}>
										<AlertDialogTrigger
											render={
												<Button
													aria-label="Uninstall"
													size="icon"
													title="Uninstall"
													variant="ghost"
												/>
											}
										>
											<Trash2Icon />
										</AlertDialogTrigger>
										<AlertDialogContent>
											<AlertDialogHeader>
												<AlertDialogTitle>
													Uninstall {pack.name}?
												</AlertDialogTitle>
												<AlertDialogDescription>
													Removes tf/custom/titan-{pack.key}. You'll download it
													again when joining a Titan server.
												</AlertDialogDescription>
											</AlertDialogHeader>
											<AlertDialogFooter>
												<AlertDialogCancel>Keep</AlertDialogCancel>
												<AlertDialogAction
													onClick={() => uninstall.mutate({ key: pack.key })}
													variant="destructive"
												>
													Uninstall
												</AlertDialogAction>
											</AlertDialogFooter>
										</AlertDialogContent>
									</AlertDialog>
								</>
							) : null}
							{remote &&
							pack.status !== "installed" &&
							pack.status !== "disabled" ? (
								<Button
									className="rounded-full"
									disabled={!tf2Found}
									onClick={() => install.mutate({ key: pack.key })}
								>
									{pack.status === "outdated" ? (
										<RefreshCwIcon data-icon="inline-start" />
									) : (
										<DownloadIcon data-icon="inline-start" />
									)}
									{pack.status === "outdated" ? "Update" : "Install"}
								</Button>
							) : null}
						</>
					)}
				</div>
			</div>
			{progress && (running || progress.phase === "failed") ? (
				<div className="mt-4 pl-[4.5rem]">
					{progress.phase === "failed" ? (
						<p className="text-destructive text-sm">{progress.message}</p>
					) : (
						<ProgressRow event={progress} name={pack.name} />
					)}
				</div>
			) : null}
		</div>
	);
}
