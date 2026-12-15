// The rows of each element's right-click menu (issue #568), as pure builders:
// the page passes what the row knows and the commands it already runs, so a
// menu never does anything its row's own buttons don't.
import {
	ArrowDownIcon,
	ArrowUpIcon,
	CopyIcon,
	DownloadIcon,
	EyeOffIcon,
	FolderIcon,
	PlayIcon,
	PowerIcon,
	RefreshCwIcon,
	ShieldCheckIcon,
	SlidersHorizontalIcon,
	StarIcon,
	StarOffIcon,
	Trash2Icon,
	UserIcon,
	XIcon,
} from "lucide-react";

import type { MenuEntry } from "./context-menu";
import { separator } from "./context-menu";
import type { PackView } from "./types";

export interface ServerMenuActions {
	connect: () => void;
	copyAddress: () => void;
	toggleFavorite: () => void;
}

/** A server row: Connect (when it is up), Copy address, Add to / Remove from favourites. */
export function serverMenuItems(
	server: { favorite: boolean; live: boolean },
	actions: ServerMenuActions
): MenuEntry[] {
	const entries: MenuEntry[] = [];
	if (server.live) {
		entries.push({
			icon: PlayIcon,
			id: "connect",
			keys: { key: "Enter" },
			label: "Connect",
			run: actions.connect,
		});
	}
	entries.push(
		{
			icon: CopyIcon,
			id: "copy-address",
			keys: { ctrl: true, key: "C" },
			label: "Copy address",
			run: actions.copyAddress,
		},
		{
			icon: server.favorite ? StarOffIcon : StarIcon,
			id: "favorite",
			keys: { key: "F" },
			label: server.favorite ? "Remove from favourites" : "Add to favourites",
			run: actions.toggleFavorite,
		}
	);
	return entries;
}

export interface ChatMenuActions {
	copyText: () => void;
	/** Staff only. */
	delete?: () => void;
	/** Someone else's message: their titan.tf profile. */
	viewProfile?: () => void;
}

/**
 * A chat message: Copy text, View profile, and Delete for staff. Reply and
 * Copy link need chat features the API doesn't have (no replies, no message
 * pages), so they aren't offered.
 */
export function chatMenuItems(actions: ChatMenuActions): MenuEntry[] {
	const entries: MenuEntry[] = [
		{
			icon: CopyIcon,
			id: "copy-text",
			label: "Copy text",
			run: actions.copyText,
		},
	];
	if (actions.viewProfile) {
		entries.push({
			icon: UserIcon,
			id: "profile",
			label: "View profile",
			run: actions.viewProfile,
		});
	}
	if (actions.delete) {
		entries.push(separator("staff"), {
			danger: true,
			icon: Trash2Icon,
			id: "delete",
			label: "Delete message",
			run: actions.delete,
		});
	}
	return entries;
}

export interface CustomMenuActions {
	/** Asks first, like the row's delete button. Absent for Titan packs (uninstalled from Downloads). */
	delete?: () => void;
	open: () => void;
	toggle: () => void;
}

/** A custom-folder entry: Enable or Disable, Show in folder, Delete. */
export function customMenuItems(
	entry: { enabled: boolean },
	actions: CustomMenuActions
): MenuEntry[] {
	const entries: MenuEntry[] = [
		{
			icon: PowerIcon,
			id: "toggle",
			label: entry.enabled ? "Disable" : "Enable",
			run: actions.toggle,
		},
		{
			icon: FolderIcon,
			id: "open",
			label: "Show in folder",
			run: actions.open,
		},
	];
	if (actions.delete) {
		entries.push(separator("delete"), {
			danger: true,
			icon: Trash2Icon,
			id: "delete",
			keys: { key: "Delete" },
			label: "Delete",
			run: actions.delete,
		});
	}
	return entries;
}

export interface PackMenuActions {
	cancel: () => void;
	install: () => void;
	openFolder: () => void;
	/** Asks first, like the pack's uninstall button. */
	uninstall: () => void;
	verify: () => void;
}

export interface PackMenuState {
	/** An install, update or verify is running for this pack. */
	running: boolean;
	tf2Found: boolean;
}

/**
 * A content pack (components/pack-row.tsx). Running: only Cancel. Otherwise
 * Install or Update when the server has a newer build, Verify files when it
 * is installed and the server can be reached, Open folder, Uninstall.
 */
export function packMenuItems(
	pack: Pick<PackView, "local" | "remote" | "status">,
	actions: PackMenuActions,
	state: PackMenuState
): MenuEntry[] {
	if (state.running) {
		return [
			{ icon: XIcon, id: "cancel", label: "Cancel", run: actions.cancel },
		];
	}
	const installed = pack.local !== null;
	const canFetch = pack.remote !== null && state.tf2Found;
	const outdated = pack.status === "outdated";
	const entries: MenuEntry[] = [];
	if (canFetch && pack.status !== "installed" && pack.status !== "disabled") {
		entries.push({
			icon: outdated ? RefreshCwIcon : DownloadIcon,
			id: "install",
			label: outdated ? "Update" : "Install",
			run: actions.install,
		});
	}
	if (installed) {
		if (canFetch) {
			entries.push({
				icon: ShieldCheckIcon,
				id: "verify",
				label: "Verify files",
				run: actions.verify,
			});
		}
		entries.push(
			{
				icon: FolderIcon,
				id: "open",
				label: "Open folder",
				run: actions.openFolder,
			},
			separator("uninstall"),
			{
				danger: true,
				icon: Trash2Icon,
				id: "uninstall",
				keys: { key: "Delete" },
				label: "Uninstall",
				run: actions.uninstall,
			}
		);
	}
	return entries;
}

export interface NavMenuActions {
	customise: () => void;
	hide: () => void;
	move: (delta: -1 | 1) => void;
}

/**
 * A sidebar item: Hide, Move up, Move down, Customise sidebar. Rows that
 * can't be used now are greyed out rather than left out, so the rows are
 * always in the same place. `at` is its place among the `count` items shown.
 */
export function navMenuItems(
	item: { at: number; count: number; locked: boolean },
	actions: NavMenuActions
): MenuEntry[] {
	return [
		{
			disabled: item.locked,
			icon: EyeOffIcon,
			id: "hide",
			label: "Hide",
			run: actions.hide,
		},
		{
			disabled: item.at <= 0,
			icon: ArrowUpIcon,
			id: "up",
			keys: { alt: true, key: "ArrowUp" },
			label: "Move up",
			run: () => actions.move(-1),
		},
		{
			disabled: item.at >= item.count - 1,
			icon: ArrowDownIcon,
			id: "down",
			keys: { alt: true, key: "ArrowDown" },
			label: "Move down",
			run: () => actions.move(1),
		},
		separator("customise"),
		{
			icon: SlidersHorizontalIcon,
			id: "customise",
			label: "Customise sidebar",
			run: actions.customise,
		},
	];
}
