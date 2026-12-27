import type { BulkJob } from "@hype/contracts/bulk-jobs";

import { showBulkToast } from "@/components/bulk-jobs/bulk-toast";
import { toast } from "@/lib/toast";

const ID = "brand-kit-progress";
const TOTAL = 1200;
const STEPS = [4, 96, 480, 1010, TOTAL];
const STEP_MS = 1200;

const sample = (done: number): BulkJob => ({
	auto: false,
	best: null,
	createdAt: "2026-12-25T00:00:00.000Z",
	done,
	failed: [],
	finishedAt: done < TOTAL ? null : "2026-12-25T00:00:06.000Z",
	id: ID,
	kind: "chests",
	label: null,
	play: null,
	reel: false,
	retrying: false,
	seen: false,
	status: done < TOTAL ? "running" : "done",
	stopping: false,
	total: TOTAL,
});

let step: ReturnType<typeof setTimeout> | undefined;

function close() {
	clearTimeout(step);
	toast.dismiss(ID);
}

/** The toast of a bulk opening (#1721), counting up to its end. */
export function showProgress(at = 0) {
	clearTimeout(step);
	const done = STEPS[at];
	if (done === undefined) {
		close();
		return;
	}
	showBulkToast(
		{ jobs: [sample(done)], onClose: close, onSee: close, onStop: close },
		ID
	);
	step = setTimeout(
		() => showProgress(at + 1),
		done < TOTAL ? STEP_MS : 2 * STEP_MS
	);
}
