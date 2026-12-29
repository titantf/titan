"use client";

import type { BulkJob, BulkKind } from "@hype/contracts/bulk-jobs";
import { Progress } from "@hype/ui/components/progress";
import {
	ToastCard,
	type ToastTone,
	toastActionClass,
} from "@hype/ui/components/toast-card";
import {
	BookCheckIcon,
	BookUpIcon,
	DicesIcon,
	EggIcon,
	LayersIcon,
	type LucideIcon,
	PackageOpenIcon,
	ScrollTextIcon,
	TagIcon,
	TicketIcon,
	UtensilsIcon,
	XIcon,
} from "lucide-react";

import { toast } from "@/lib/toast";
import { bulkPercent, isRunning } from "./bulk-model";
import { bulkNote, bulkTitle } from "./bulk-words";

const TOAST_ID = "bulk-jobs";

const ICONS: Record<BulkKind, LucideIcon> = {
	cards: LayersIcon,
	chests: PackageOpenIcon,
	collection: BookCheckIcon,
	contracts: ScrollTextIcon,
	eggs: EggIcon,
	feed: UtensilsIcon,
	lottery: TicketIcon,
	safe: DicesIcon,
	sell: TagIcon,
	takeout: BookUpIcon,
};

/** More would cover a phone; the next result shows once one was looked at. */
const MAX_ROWS = 3;

function toneOf(job: BulkJob): ToastTone {
	if (isRunning(job)) {
		return job.retrying ? "warning" : "info";
	}
	return job.done > 0 ? "success" : "warning";
}

function JobRow({
	job,
	onClose,
	onSee,
	onStop,
}: {
	job: BulkJob;
	onClose: (id: string) => void;
	onSee: (id: string) => void;
	onStop: (id: string) => void;
}) {
	const Icon = ICONS[job.kind];
	const running = isRunning(job);
	const title = bulkTitle(job);
	return (
		// A screen reader is told how it ended, not every step of the counter.
		<div
			aria-live={running ? "off" : "polite"}
			className="relative"
			role="status"
		>
			<ToastCard
				action={
					running ? (
						<button
							aria-label={`Stop: ${title}`}
							className={`${toastActionClass} disabled:opacity-60`}
							disabled={job.stopping}
							onClick={() => onStop(job.id)}
							type="button"
						>
							{job.stopping ? "Stopping…" : "Stop"}
						</button>
					) : (
						<>
							<button
								className={toastActionClass}
								onClick={() => onSee(job.id)}
								type="button"
							>
								See result
							</button>
							<button
								aria-label={`Close: ${title}`}
								className="-mr-2 grid size-7 shrink-0 place-items-center rounded-full opacity-70 outline-none hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring"
								onClick={() => onClose(job.id)}
								title="Close"
								type="button"
							>
								<XIcon aria-hidden="true" className="size-4" />
							</button>
						</>
					)
				}
				badge={<Icon />}
				className={running ? "pb-5!" : undefined}
				description={bulkNote(job)}
				title={<span className="tabular-nums">{title}</span>}
				tone={toneOf(job)}
			/>
			{/* Under the text, in the card's own (inverted) colours. */}
			{running ? (
				<Progress
					aria-label={title}
					className="absolute right-5 bottom-2.5 left-[3.625rem] **:data-[slot=progress-indicator]:bg-background **:data-[slot=progress-track]:bg-background/25"
					value={bulkPercent(job)}
				/>
			) : null}
		</div>
	);
}

interface BulkToastProps {
	jobs: readonly BulkJob[];
	/** Puts a finished job away without a look at its result. */
	onClose: (id: string) => void;
	onSee: (id: string) => void;
	onStop: (id: string) => void;
}

/** A row per job. The Toaster draws it, so all it needs comes in as props. */
function BulkToast({ jobs, onClose, onSee, onStop }: BulkToastProps) {
	return (
		// The full toast width all the time: the counter must not resize it.
		<div className="flex w-(--width) flex-col gap-2">
			{jobs.slice(0, MAX_ROWS).map((job) => (
				<JobRow
					job={job}
					key={job.id}
					onClose={onClose}
					onSee={onSee}
					onStop={onStop}
				/>
			))}
		</div>
	);
}

/**
 * Shows or updates the one toast of all bulk jobs (#1721): Stop while a job
 * runs, and "See result" until the player looked at it or closed it. The brand
 * kit's sample has an `id` of its own.
 */
export function showBulkToast(props: BulkToastProps, id = TOAST_ID) {
	toast.custom(() => <BulkToast {...props} />, {
		dismissible: false,
		duration: Number.POSITIVE_INFINITY,
		id,
	});
}

export function hideBulkToast() {
	toast.dismiss(TOAST_ID);
}
