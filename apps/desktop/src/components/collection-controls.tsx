// What a collection can do, for its card and its own page (#1542): get the
// parts that are missing, cancel, uninstall with the question first, and how
// far it is. Each part is a normal pack, installed through the same queue.
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";
import { DownloadIcon, RefreshCwIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
	type CollectionView,
	collectionState,
	failedPart,
	getLabel,
	installedParts,
	type Now,
	partsToGet,
	type Removal,
	removalOf,
	removalText,
} from "../lib/collections";
import type { MenuEntry } from "../lib/context-menu";
import { canFetchPack } from "../lib/pack-target";
import { dropContentProgress, keys, useCommand } from "../lib/queries";
import { ConfirmAction } from "./confirm-action";
import { useInstalls } from "./install-provider";

export function useCollectionControls(
	view: CollectionView,
	views: readonly CollectionView[],
	now: Now,
	tf2Found: boolean
) {
	const { name } = view;
	const queue = useInstalls();
	const [confirming, setConfirming] = useState(false);
	const cancelPack = useCommand("cancel_content_operation", [keys.content]);
	const uninstallPack = useCommand("uninstall_content_pack", [
		keys.content,
		keys.custom,
	]);
	const packs = view.parts.map((part) => part.pack);
	const missing = partsToGet(view).map((part) => part.pack);
	const fetchable = missing.filter((pack) => canFetchPack(pack, tf2Found));
	const removal = removalOf(view, views);
	const state = collectionState(view, now);
	const busy = state.kind === "running" || state.kind === "waiting";
	const label = getLabel(view);
	const canGet = fetchable.length > 0;
	const canUninstall = installedParts(view) > 0;

	const cancel = () => {
		// The queue first, so nothing new starts, then what runs.
		queue.drop(packs.map((pack) => pack.key));
		for (const pack of packs.filter(now.running)) {
			cancelPack.mutate({ key: pack.key });
		}
	};
	const get = () => queue.enqueue(fetchable.map((pack) => pack.key));
	const askUninstall = () => setConfirming(true);
	const uninstall = async () => {
		// The question has closed by now: say that it runs (#1533).
		const running = toast.loading(`Uninstalling ${name}`);
		try {
			for (const { key } of removal.remove) {
				// biome-ignore lint/performance/noAwaitInLoops: one folder at a time, so an error stops the rest
				await uninstallPack.mutateAsync({ key });
				dropContentProgress(key);
			}
			toast.success(`${name} uninstalled`);
		} catch {
			// useCommand already said what went wrong.
		} finally {
			toast.dismiss(running);
		}
	};

	const menu = (): MenuEntry[] => {
		if (busy) {
			return [{ icon: XIcon, id: "cancel", label: "Cancel", run: cancel }];
		}
		const entries: MenuEntry[] = [];
		if (canGet) {
			entries.push({
				icon: label === "Update" ? RefreshCwIcon : DownloadIcon,
				id: "install",
				label,
				run: get,
			});
		}
		if (canUninstall) {
			entries.push({
				danger: true,
				icon: Trash2Icon,
				id: "uninstall",
				keys: { key: "Delete" },
				label: "Uninstall",
				run: askUninstall,
			});
		}
		return entries;
	};

	return {
		busy,
		canGet,
		canUninstall,
		dialog: (
			<UninstallCollection
				name={name}
				onConfirm={uninstall}
				onOpenChange={setConfirming}
				open={confirming}
				removal={removal}
			/>
		),
		failure: failedPart(view, now),
		label,
		menu,
		missing,
		on: { cancel, get, uninstall: askUninstall },
		state,
	};
}

export type CollectionControls = ReturnType<typeof useCollectionControls>;

function UninstallCollection({
	name,
	onConfirm,
	onOpenChange,
	open,
	removal,
}: {
	name: string;
	onConfirm: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	removal: Removal;
}) {
	const nothing = removal.remove.length === 0;
	return (
		<AlertDialog onOpenChange={onOpenChange} open={open}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Uninstall {name}?</AlertDialogTitle>
					<AlertDialogDescription>
						{removalText(removal)}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>{nothing ? "Close" : "Keep"}</AlertDialogCancel>
					{nothing ? null : (
						<ConfirmAction onClick={onConfirm} variant="destructive">
							Uninstall
						</ConfirmAction>
					)}
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
