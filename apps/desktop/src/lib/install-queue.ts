import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { keys } from "./keys";
import { editsNote, movedNote } from "./moved-packs";
import { useEvent } from "./queries";
import { call, errorMessage } from "./tauri";
import type { InstallReport, ProgressEvent } from "./types";

/*
 * The queue behind Install all and Update all runs in Rust (#1101,
 * `content/queue.rs`), with the update of outdated packs: the page
 * is let go while the launcher sits in the tray or TF2 runs, and downloads
 * keep going without it. This side shows the queue and says how each pack
 * ended, including the ones that ended while no page was loaded.
 */

/** The packs waiting, in order, and the one installing. */
export interface QueueView {
	queued: string[];
	running: string | null;
}

/** How a queued pack ended. */
export interface QueueOutcome {
	/** The pack's name when auto-update installed it. */
	autoName: string | null;
	code: string | null;
	key: string;
	message: string | null;
	moved: InstallReport["moved"];
	ok: boolean;
	savedEdits?: number;
}

export interface QueueCommands {
	/** The progress of every pack being installed, verified or repaired. */
	content_progress: { args: undefined; result: ProgressEvent[] };
	/** Takes packs that have not started out (all of them without `keys`). */
	drop_installs: { args: { keys?: string[] }; result: QueueView };
	/** These packs, one at a time, after any already queued. */
	enqueue_installs: { args: { keys: string[] }; result: QueueView };
	/** Asked once as the page starts: the queue and the results it missed. */
	install_queue: {
		args: undefined;
		result: QueueView & { missed: QueueOutcome[] };
	};
	/** In the tray the window stays while a party or a queue hangs on the page. */
	keep_window: { args: { keep: boolean }; result: null };
	/** Where the page is, so a rebuilt window comes back there. */
	save_view: { args: { hash: string; scroll: number }; result: null };
	window_in_front: { args: undefined; result: boolean };
}

export interface QueueEvents {
	"content://installed": QueueOutcome;
	"content://queue": QueueView;
}

/** Ends nobody is told about: a stop on purpose, a pack already running. */
const QUIET = new Set(["BUSY", "CANCELLED"]);

/** The toast for one result. */
export function tellOutcome(outcome: QueueOutcome) {
	const note =
		[editsNote(outcome.savedEdits), movedNote(outcome.moved)]
			.filter(Boolean)
			.join(" ") || undefined;
	// Auto-update tries again: a pack's newest result replaces the one before.
	const id = `pack-${outcome.key}`;
	if (outcome.ok) {
		if (outcome.autoName) {
			toast.success(`${outcome.autoName} updated`, { description: note, id });
		} else if (note) {
			toast.success(note);
		}
		return;
	}
	const code = outcome.code ?? "";
	if (QUIET.has(code)) {
		return;
	}
	if (outcome.autoName && code === "GAME_RUNNING") {
		toast.info(`${outcome.autoName} updates when you close TF2`, { id });
		return;
	}
	const message = errorMessage(outcome);
	toast.error(
		outcome.autoName
			? `Couldn't update ${outcome.autoName}. ${message}`
			: message,
		{ id }
	);
}

const EMPTY: QueueView = { queued: [], running: null };

/** The app-wide queue; mounted once (components/install-provider.tsx). */
export function useInstallQueue() {
	const client = useQueryClient();
	const [view, setView] = useState<QueueView>(EMPTY);
	const settled = useCallback(
		(outcome: QueueOutcome) => {
			tellOutcome(outcome);
			client.invalidateQueries({ queryKey: keys.content });
			client.invalidateQueries({ queryKey: keys.custom });
		},
		[client]
	);
	useEvent("content://queue", setView);
	useEvent("content://installed", settled);
	useEffect(() => {
		let live = true;
		call("install_queue")
			.then(({ missed, queued, running }) => {
				if (live) {
					setView({ queued, running });
				}
				for (const outcome of missed) {
					settled(outcome);
				}
			})
			.catch(() => undefined);
		return () => {
			live = false;
		};
	}, [settled]);

	const enqueue = useCallback((packs: string[]) => {
		call("enqueue_installs", { keys: packs })
			.then(setView)
			.catch((error) => toast.error(errorMessage(error)));
	}, []);
	const drop = useCallback((packs?: string[]) => {
		call("drop_installs", { keys: packs })
			.then(setView)
			.catch(() => undefined);
	}, []);

	return {
		busy: view.running !== null,
		drop,
		enqueue,
		queued: view.queued,
	};
}
