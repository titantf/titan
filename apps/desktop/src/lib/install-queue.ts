import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { backupAtStart, showBackup } from "./backup-run";
import { isOnline } from "./connection";
import { forgetFresh, freshEnded } from "./fresh-copy";
import { keys } from "./keys";
import { cameLate, type Late } from "./late-results";
import { editsNote, movedNote } from "./moved-packs";
import { damageText } from "./pack-look";
import { useCommand } from "./queries";
import { call, errorMessage, onEvent } from "./tauri";
import type {
	BackupProgress,
	InstallReport,
	PackView,
	ProgressEvent,
	VerifyReport,
} from "./types";

/*
 * The queue behind Install all and Update all runs in Rust (#1101,
 * `content/queue.rs`), with the update of outdated packs: the page
 * is let go while the launcher sits in the tray or TF2 runs, and downloads
 * keep going without it. This side shows the queue and says how each pack
 * ended, including the ones that ended while no page was loaded: also an
 * install or Verify by a pack's own button, whose page is gone.
 */

/** The packs waiting, in order, and the one installing. */
export interface QueueView {
	queued: string[];
	running: string | null;
}

/** How a pack ended. */
export interface QueueOutcome {
	/** The pack's name when auto-update installed it. */
	autoName: string | null;
	code: string | null;
	/** Downloaded into a new folder (lib/fresh-copy.ts). */
	fresh?: boolean;
	key: string;
	message: string | null;
	moved: InstallReport["moved"];
	ok: boolean;
	savedEdits?: number;
	/** What Verify found; null for an install. */
	verified?: VerifyReport | null;
}

export interface QueueCommands {
	/** The progress of every pack being installed, verified or repaired. */
	content_progress: { args: undefined; result: ProgressEvent[] };
	/** Takes packs that have not started out (all of them without `keys`). */
	drop_installs: { args: { keys?: string[] }; result: QueueView };
	/** These packs, one at a time, after any already queued. */
	enqueue_installs: {
		args: { fresh?: boolean; keys: string[] };
		result: QueueView;
	};
	/** Asked once as the page starts: the queue and the results it missed. */
	install_queue: {
		args: undefined;
		result: QueueView & {
			backup: BackupProgress | null;
			late: Late[];
			missed: QueueOutcome[];
		};
	};
	/** In the tray the window stays while a party or a queue hangs on the page. */
	keep_window: { args: { keep: boolean }; result: null };
	/** Where the page is, so a rebuilt window comes back there. */
	save_view: {
		args: { hash: string; memory: string | null; scroll: number };
		result: null;
	};
	window_in_front: { args: undefined; result: boolean };
}

export interface QueueEvents {
	"content://installed": QueueOutcome;
	"content://queue": QueueView;
	/** For a page that did not start it itself. */
	"launcher://late": Late;
}

/** Ends nobody is told about: a stop on purpose, a pack already running. */
const QUIET = new Set(["BUSY", "CANCELLED"]);

/** The toast for one result. `name`: the pack's, when it is known. */
export function tellOutcome(outcome: QueueOutcome, name?: string) {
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
	if (outcome.autoName) {
		toast.error(`Couldn't update ${outcome.autoName}. ${message}`, { id });
	} else if (outcome.fresh && name) {
		toast.error(`Couldn't download ${name}. ${message}`, { id });
	} else {
		toast.error(message, { id });
	}
}

/** The toast for what Verify found. */
export function tellVerified(
	name: string,
	report: VerifyReport,
	repair: () => void
) {
	const id = `verify-${report.key}`;
	if (report.ok) {
		toast.dismiss(id);
		toast.success(`${name}: all ${report.checked} files verified`);
		return;
	}
	const online = isOnline();
	// Stays until it is closed or repaired: a missing file is easy to
	// miss, and Verify may end long after the button was pressed.
	toast.warning(damageText({ key: report.key, name }, report, online), {
		action: online ? { label: "Repair", onClick: repair } : undefined,
		closeButton: true,
		duration: Number.POSITIVE_INFINITY,
		id,
	});
}

const EMPTY: QueueView = { queued: [], running: null };

/** The app-wide queue; mounted once (components/install-provider.tsx). */
export function useInstallQueue() {
	const client = useQueryClient();
	const [view, setView] = useState<QueueView>(EMPTY);
	const [loaded, setLoaded] = useState(false);
	const { mutate: repair } = useCommand("install_content_pack", [
		keys.content,
		keys.custom,
	]);
	// Verify whose page is gone: the pack's name comes from the list.
	const verified = useCallback(
		async (report: VerifyReport) => {
			const { key } = report;
			const content = await client
				.ensureQueryData({
					queryFn: () => call("list_content_packs"),
					queryKey: keys.content,
				})
				.catch(() => null);
			const name = content?.packs.find((pack) => pack.key === key)?.name ?? key;
			tellVerified(name, report, () =>
				repair(
					{ key, mode: "repair" },
					{
						onSuccess: ({ savedEdits }) =>
							toast.success(
								[`${name} is installed.`, editsNote(savedEdits)]
									.filter(Boolean)
									.join(" ")
							),
					}
				)
			);
		},
		[client, repair]
	);
	const settled = useCallback(
		(outcome: QueueOutcome) => {
			if (outcome.verified) {
				verified(outcome.verified);
				return;
			}
			if (outcome.fresh) {
				freshEnded(outcome);
			}
			const packs = client.getQueryData<{ packs: PackView[] }>(
				keys.content
			)?.packs;
			tellOutcome(outcome, packs?.find((p) => p.key === outcome.key)?.name);
			client.invalidateQueries({ queryKey: keys.content });
			client.invalidateQueries({ queryKey: keys.custom });
		},
		[client, verified]
	);
	useEffect(() => {
		let live = true;
		const listening = [
			onEvent("content://queue", setView),
			onEvent("content://installed", settled),
			onEvent("launcher://late", (late) => cameLate(late)),
			onEvent("custom://backup", showBackup),
		];
		// Rust sends events from this call on, so every listener is there first.
		const start = async () => {
			await Promise.allSettled(listening);
			if (!live) {
				return;
			}
			const { backup, late, missed, queued, running } =
				await call("install_queue");
			setView({ queued, running });
			backupAtStart(backup);
			cameLate(...late);
			for (const outcome of missed) {
				settled(outcome);
			}
			setLoaded(true);
		};
		start().catch(() => undefined);
		return () => {
			live = false;
			for (const one of listening) {
				one.then((stop) => stop()).catch(() => undefined);
			}
		};
	}, [settled]);

	const enqueue = useCallback((packs: string[], fresh?: boolean) => {
		call("enqueue_installs", { fresh, keys: packs })
			.then(setView)
			.catch((error) => toast.error(errorMessage(error)));
	}, []);
	const drop = useCallback((packs?: string[]) => {
		forgetFresh(packs);
		call("drop_installs", { keys: packs })
			.then(setView)
			.catch(() => undefined);
	}, []);

	return {
		drop,
		enqueue,
		loaded,
		queued: view.queued,
		running: view.running,
	};
}
