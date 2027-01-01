import { Alert } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { ArchiveIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { formatBytes } from "../lib/format";
import {
	askFreshCopy,
	type FreshPhase,
	phaseOf,
	stopFreshCopy,
	useFreshCopy,
	wantFreshCopy,
} from "../lib/fresh-copy";
import { keys, useCommand, useContent, useLegacy } from "../lib/queries";
import { saveChoice, savedText } from "../lib/saved-choice";
import { call } from "../lib/tauri";
import type { LegacyCleanup } from "../lib/types";
import { useInstalls } from "./install-provider";

/** Set once the player undid a move: from then on only offer it. */
const KEPT_KEY = "titan.legacy-dlc.kept";
const MOVED_KEY = "titan.legacy-dlc.moved";
const INVALIDATE = [keys.legacy, keys.custom, keys.content];

const items = (n: number) => (n === 1 ? "1 item" : `${n} items`);

const isKept = () => savedText(KEPT_KEY) === "1";

/** The last move: its Undo stays, also after a restart, until it is answered. */
function savedMove(): LegacyCleanup | null {
	try {
		return JSON.parse(savedText(MOVED_KEY) ?? "null");
	} catch {
		return null;
	}
}

function Notice({ actions, text }: { actions: ReactNode; text: string }) {
	return (
		<div className="ln-notice shrink-0 px-8">
			<Alert role="status">
				<div className="flex min-w-0 items-center gap-3">
					<ArchiveIcon aria-hidden className="size-4 shrink-0" />
					<p className="min-w-0 flex-1 truncate text-foreground" title={text}>
						{text}
					</p>
					<div className="flex shrink-0 gap-2">{actions}</div>
				</div>
			</Alert>
		</div>
	);
}

/** After a move: queues Titan content from scratch once the API answers. */
function useFreshContent() {
	const { data } = useContent();
	const { enqueue, loaded } = useInstalls();
	const copy = useFreshCopy();
	const due = copy.left !== null && !copy.asked && loaded;
	useEffect(() => {
		if (due && data?.tf2Found && !data.offlineReason) {
			const packs = askFreshCopy(data.packs);
			if (packs.length > 0) {
				enqueue(packs, true);
			}
		}
	}, [due, data, enqueue]);
	return phaseOf(copy);
}

const FRESH_TEXT: Record<FreshPhase, string> = {
	done: " Downloaded a fresh copy of Titan content.",
	failed: " The fresh download of Titan content tries again next launch.",
	idle: " A fresh copy of Titan content downloads once Titan is reachable.",
	running: " Downloading a fresh copy of Titan content…",
	stopped: "",
};

/**
 * Old Titan 2 DLC in tf/custom clashes with current Titan content. Checked
 * when the launcher starts, on every page: the first time it is found it is
 * moved to tf/custom/_titan_backup_<date> (with Undo) and Titan content is
 * downloaded again from scratch. An Undo stops those downloads, and from then
 * on it is only offered.
 */
export function LegacyDlc() {
	const tf2Found = useContent().data?.tf2Found ?? false;
	const legacy = useLegacy(tf2Found);
	const [moved, setMoved] = useState(savedMove);
	const keepMove = (move: LegacyCleanup | null) => {
		saveChoice(MOVED_KEY, move && JSON.stringify(move));
		setMoved(move);
	};
	const [hidden, setHidden] = useState<string | null>(null);
	const tried = useRef(false);
	const fresh = useFreshContent();
	const { drop, running } = useInstalls();
	const remove = useCommand("remove_legacy_content", INVALIDATE, {
		success: (r) => {
			keepMove(r);
			wantFreshCopy();
			return null;
		},
	});
	const restore = useCommand("restore_legacy_content", INVALIDATE, {
		// The old DLC stays away, so its packs are still needed.
		error: wantFreshCopy,
		success: () => {
			saveChoice(KEPT_KEY, "1");
			keepMove(null);
			return "Moved the old Titan 2 DLC back to tf/custom";
		},
	});

	const entries = legacy.data?.entries ?? [];
	const key = entries.map((e) => e.name).join("\n");
	const { mutate } = remove;
	useEffect(() => {
		if (!key || tried.current || isKept()) {
			return;
		}
		tried.current = true;
		mutate({ names: key.split("\n") });
	}, [key, mutate]);

	const undo = (backup: string) => {
		const left = stopFreshCopy();
		if (left.length > 0) {
			drop(left);
		}
		if (running && left.includes(running)) {
			// One that has just ended has nothing left to stop.
			call("cancel_content_operation", { key: running }).catch(() => undefined);
		}
		restore.mutate({ backup });
	};

	if (moved) {
		return (
			<Notice
				actions={
					<>
						<Button
							busy={restore.isPending}
							className="rounded-full"
							onClick={() => undo(moved.backupName)}
							size="sm"
						>
							Undo
						</Button>
						<Button
							className="rounded-full"
							disabled={restore.isPending}
							onClick={() => keepMove(null)}
							size="sm"
							variant="ghost"
						>
							Dismiss
						</Button>
					</>
				}
				text={`Old Titan 2 DLC moved to tf/custom/${moved.backupName} (${items(moved.moved.length)}, ${formatBytes(moved.size)}).${FRESH_TEXT[fresh]}`}
			/>
		);
	}
	if (remove.isPending) {
		return <Notice actions={null} text="Moving old Titan 2 DLC to a backup…" />;
	}
	if (!tf2Found || entries.length === 0 || hidden === key) {
		return null;
	}
	return (
		<Notice
			actions={
				<>
					<Button
						className="rounded-full"
						onClick={() => mutate({ names: key.split("\n") })}
						size="sm"
					>
						Move to backup
					</Button>
					<Button
						className="rounded-full"
						onClick={() => setHidden(key)}
						size="sm"
						variant="outline"
					>
						Not now
					</Button>
				</>
			}
			text={`Old Titan 2 DLC in tf/custom: ${entries.map((e) => e.name).join(", ")} (${formatBytes(legacy.data?.totalSize ?? 0)}).`}
		/>
	);
}
