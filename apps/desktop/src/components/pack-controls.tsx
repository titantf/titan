// What a content pack can do, for its card and its own page: the install,
// verify, repair and uninstall commands, the right-click menu with the same
// rows, the uninstall question and the pack's state right now.
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";
import type { MouseEvent } from "react";
import { useState } from "react";
import { toast } from "sonner";

import { useConnection } from "../lib/connection";
import { packMenuItems } from "../lib/element-menus";
import { useTf2Open } from "../lib/game-run";
import { entryName, isMod } from "../lib/mods";
import { editsNote, movedNote } from "../lib/moved-packs";
import { packState, waitNote } from "../lib/pack-look";
import { canFetchPack, isPicturesPack } from "../lib/pack-target";
import {
	clearContentProgress,
	isActivePhase,
	keys,
	useCommand,
	useContent,
	useSettings,
} from "../lib/queries";
import { errorCode } from "../lib/tauri";
import type { PackView, ProgressEvent, VerifyReport } from "../lib/types";
import { ConfirmAction } from "./confirm-action";
import { useInstalls } from "./install-provider";
import { useOneHud } from "./one-hud";

/** A pack the backend reports busy or whose last progress event is running. */
export const isPackRunning = (pack: PackView, progress?: ProgressEvent) =>
	pack.busy || isActivePhase(progress?.phase);

/** Opens an element's right-click menu under the button that was pressed. */
export function openMenuFrom(event: MouseEvent<HTMLElement>) {
	const rect = event.currentTarget.getBoundingClientRect();
	event.currentTarget.dispatchEvent(
		new window.MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			clientX: rect.left,
			clientY: rect.bottom + 4,
		})
	);
}

const countFiles = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/** What Verify found wrong, and what puts it right. */
function damageText(pack: PackView, report: VerifyReport, online: boolean) {
	const { corrupted, missing } = report;
	const found = [
		missing.length > 0 && `${countFiles(missing.length)} missing`,
		corrupted.length > 0 && `${countFiles(corrupted.length)} changed`,
	]
		.filter(Boolean)
		.join(", ");
	let fix = "Repair it once you're back online.";
	if (online) {
		fix = isMod(pack.key)
			? "Repair puts the original files back and saves yours in #your-edits."
			: "Repair puts the original files back.";
	}
	return `${pack.name}: ${found}. ${fix}`;
}

export function usePackControls(
	pack: PackView,
	progress: ProgressEvent | undefined,
	tf2Found: boolean
) {
	const { key, name } = pack;
	const queue = useInstalls();
	const online = useConnection().state === "online";
	const { data: content } = useContent();
	const named = (entries: string[]) =>
		entries.map((entry) => entryName(entry, content?.packs ?? [])).join(", ");
	const invalidate = [keys.content, keys.custom];
	// A failed command must never leave the pack locked on stale progress
	// (BUSY means another operation on this pack owns the progress).
	const unlock = (error: unknown) => {
		if (errorCode(error) !== "BUSY") {
			clearContentProgress(key);
		}
	};
	const install = useCommand("install_content_pack", invalidate, {
		error: unlock,
		success: (r) =>
			r.upToDate
				? `${name} is already up to date`
				: [
						`${name} is installed.`,
						r.turnedOff.length > 0
							? `Turned off: ${named(r.turnedOff)}.`
							: undefined,
						editsNote(r.savedEdits),
						movedNote(r.moved),
					]
						.filter(Boolean)
						.join(" "),
	});
	const verify = useCommand("verify_content_pack", [], {
		error: unlock,
		success: (r) => {
			const id = `verify-${key}`;
			if (r.ok) {
				toast.dismiss(id);
				return `${name}: all ${r.checked} files verified`;
			}
			// Stays until it is closed or repaired: a missing file is easy to
			// miss, and Verify may end long after the button was pressed.
			toast.warning(damageText(pack, r, online), {
				action: online
					? {
							label: "Repair",
							onClick: () => install.mutate({ key, mode: "repair" }),
						}
					: undefined,
				closeButton: true,
				duration: Number.POSITIVE_INFINITY,
				id,
			});
			return null;
		},
	});
	const uninstall = useCommand("uninstall_content_pack", invalidate, {
		running: `Uninstalling ${name}`,
		success: () => `${name} uninstalled`,
	});
	const cancel = useCommand("cancel_content_operation", [keys.content], {
		success: (cancelled) => {
			// Nothing was running (stale progress): unlock the pack.
			if (!cancelled) {
				clearContentProgress(key);
			}
			return null;
		},
	});
	const openCustom = useCommand("open_custom_folder");
	const openPictures = useCommand("open_pictures_folder");
	// Asked from the menu and from the pack's page.
	const [confirming, setConfirming] = useState(false);
	// One HUD at a time: asks before another one goes off for this one.
	const hud = useOneHud(pack, named);

	const running =
		isPackRunning(pack, progress) ||
		install.isPending ||
		verify.isPending ||
		hud.turningOn;
	const queued = !running && queue.queued.includes(key);
	const auto = useSettings().data?.autoUpdateContent ?? false;
	const playing = useTf2Open();
	const waits = running || queued ? null : waitNote(pack, { auto, playing });
	const on = {
		cancel: () => {
			queue.drop([key]);
			if (!queued) {
				cancel.mutate({ key });
			}
		},
		install: () => hud.ask("Install", () => install.mutate({ key })),
		openFolder: () =>
			isPicturesPack(pack)
				? openPictures.mutate({ key })
				: openCustom.mutate({
						enabled: pack.status !== "disabled",
						name: `titan-${key}`,
					}),
		repair: () => install.mutate({ key, mode: "repair" }),
		turnOn: hud.turnOn,
		uninstall: () => setConfirming(true),
		verify: () => verify.mutate({ key }),
	};

	return {
		canFetch: canFetchPack(pack, tf2Found),
		dialog: (
			<>
				<UninstallDialog
					onConfirm={() => uninstall.mutate({ key })}
					onOpenChange={setConfirming}
					open={confirming}
					pack={pack}
				/>
				{hud.dialog}
			</>
		),
		menu: () =>
			packMenuItems(pack, on, { running: running || queued, tf2Found }),
		on,
		// An update that waits for TF2 to close has not failed.
		state: packState(pack, {
			progress: waits ? undefined : progress,
			queued,
			running,
		}),
		waits,
	};
}

export type PackControls = ReturnType<typeof usePackControls>;

function uninstallText(pack: PackView): string {
	if (isPicturesPack(pack)) {
		return `Removes the pack's pictures from ${pack.folder ?? "your Pictures folder"}. Pictures you added there stay.`;
	}
	return isMod(pack.key)
		? `Removes tf/custom/titan-${pack.key}, with anything you changed or added in it.`
		: `Removes tf/custom/titan-${pack.key}. You'll download it again when joining a Titan server.`;
}

function UninstallDialog({
	onConfirm,
	onOpenChange,
	open,
	pack,
}: {
	onConfirm: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	pack: PackView;
}) {
	return (
		<AlertDialog onOpenChange={onOpenChange} open={open}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Uninstall {pack.name}?</AlertDialogTitle>
					<AlertDialogDescription>{uninstallText(pack)}</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep</AlertDialogCancel>
					<ConfirmAction onClick={onConfirm} variant="destructive">
						Uninstall
					</ConfirmAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
