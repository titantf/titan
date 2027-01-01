"use client";

// Auto slot (#1772): puts everything the book misses from the backpack into it
// at once. First the choices, then the copies they would slot; only those
// are sent, and the server slots them as a bulk job (#1721), so the page can
// be left.
import type { BulkJobStart } from "@hype/contracts/bulk-jobs";
import type {
	AutoSlotChoices,
	AutoSlotPreview,
	CollectionJobRequest,
} from "@hype/contracts/collection-auto-slot";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, InfoIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { useBulkStart } from "@/components/bulk-jobs/use-bulk-jobs";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { AutoSlotChoicesForm, readyOptions } from "./auto-slot-choices";
import {
	itemsText,
	leftLine,
	previewQuery,
	readChoices,
	saveChoices,
	shownChoices,
	xpOfCopies,
} from "./auto-slot-model";
import { AutoSlotCopies } from "./auto-slot-preview";
import { INVENTORY_KEY, toastError, useDebounced } from "./hooks";
import type { CollectionSection } from "./types";

/** What the window was opened for: the whole book, or one section of it. */
export interface AutoSlotOpening {
	section: string | null;
}

/** What the player looks at in the second step; it no longer changes. */
interface Shown {
	choices: AutoSlotChoices;
	preview: AutoSlotPreview;
}

/** The choices, kept in this browser. */
function useChoices(section: string | null) {
	const [choices, setChoices] = useState<AutoSlotChoices>(() => {
		const saved = readChoices();
		return section === null ? saved : { ...saved, sections: [section] };
	});
	const change = (next: AutoSlotChoices) => {
		setChoices(next);
		// A section's own button does not change what the big one starts with.
		saveChoices(
			section === null ? next : { ...next, sections: readChoices().sections }
		);
	};
	return [choices, change] as const;
}

function Found({ preview }: { preview: AutoSlotPreview }) {
	const { copies, left } = preview;
	const kept = leftLine(left);
	return (
		<div className="space-y-0.5 text-sm" role="status">
			<p className="font-medium">
				{copies.length > 0 ? (
					<>
						{itemsText(copies.length)} can go into your book,{" "}
						<CurrencyAmount
							amount={xpOfCopies(copies)}
							currency="xp"
							sign="+"
						/>
					</>
				) : (
					"Nothing to slot with these choices."
				)}
			</p>
			{kept ? <p className="text-muted-foreground text-xs">{kept}</p> : null}
		</div>
	);
}

function ChoicesStep({
	choices,
	onChange,
	onNext,
	sections,
}: {
	choices: AutoSlotChoices;
	onChange: (choices: AutoSlotChoices) => void;
	onNext: (shown: Shown) => void;
	sections: readonly CollectionSection[];
}) {
	const options = useMemo(() => readyOptions(sections), [sections]);
	const asked = useDebounced(choices, 300);
	const query = previewQuery(shownChoices(asked, options));
	const preview = useQuery({
		// A copy can leave the backpack at any time: always as it is now.
		gcTime: 0,
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<AutoSlotPreview>(
				"/api/inventory/collection/auto-slot/preview",
				query
			),
		queryKey: [...INVENTORY_KEY, "auto-slot", query],
		staleTime: 0,
	});
	const { data } = preview;
	const current =
		asked === choices && !preview.isPlaceholderData && !preview.isFetching;
	return (
		<>
			<DialogHeader>
				<DialogTitle>Auto slot</DialogTitle>
				<DialogDescription>
					Slots one copy of every missing item you have in your backpack. You
					see each copy before anything happens.
				</DialogDescription>
			</DialogHeader>
			<AutoSlotChoicesForm
				choices={choices}
				onChange={onChange}
				options={options}
			/>
			{preview.error ? (
				<QueryError
					error={preview.error}
					onRetry={() => preview.refetch()}
					title="Couldn't look through your backpack"
				/>
			) : null}
			{data && !preview.error ? <Found preview={data} /> : null}
			<DialogFooter>
				<Button
					busy={!(current || preview.error)}
					disabled={!(current && data?.copies.length)}
					onClick={() => (data ? onNext({ choices, preview: data }) : null)}
				>
					{data?.copies.length
						? `See the ${itemsText(data.copies.length)}`
						: "See the items"}
				</Button>
			</DialogFooter>
		</>
	);
}

function PreviewStep({
	onBack,
	onStarted,
	shown: { choices, preview },
}: {
	onBack: () => void;
	onStarted: () => void;
	shown: Shown;
}) {
	const [off, setOff] = useState<ReadonlySet<string>>(new Set());
	const start = useBulkStart<CollectionJobRequest>(
		"/api/inventory/collection/auto-slot/jobs"
	);
	const used = preview.copies.filter(({ id }) => !off.has(id));
	const slot = useMutation({
		mutationFn: (): Promise<BulkJobStart> =>
			start({
				copies: used.map(({ id, item }) => ({ id, itemId: item.itemId })),
				rules: { moreThan: choices.moreThan, never: choices.never },
			}),
		onError: toastError,
		onSuccess: ({ started }) => {
			// Another one still runs: the player keeps what they picked.
			if (started) {
				onStarted();
			}
		},
	});
	const toggle = (id: string) =>
		setOff((before) => {
			const next = new Set(before);
			if (!next.delete(id)) {
				next.add(id);
			}
			return next;
		});
	return (
		<>
			<DialogHeader>
				<DialogTitle>
					{itemsText(used.length)},{" "}
					<CurrencyAmount amount={xpOfCopies(used)} currency="xp" sign="+" />
				</DialogTitle>
				<DialogDescription>
					These exact copies go into your book. Press one to keep it.
				</DialogDescription>
			</DialogHeader>
			<AutoSlotCopies
				disabled={slot.isPending}
				off={off}
				onToggle={toggle}
				preview={preview}
			/>
			<Alert>
				<InfoIcon />
				<AlertDescription>
					You can take them out again later. While a copy is in the book it
					can't be equipped, traded or sold.
				</AlertDescription>
			</Alert>
			<DialogFooter>
				<Button disabled={slot.isPending} onClick={onBack} variant="ghost">
					<ArrowLeftIcon />
					Back
				</Button>
				<Button
					busy={slot.isPending}
					disabled={used.length === 0}
					onClick={() => slot.mutate()}
				>
					Slot {itemsText(used.length)}
				</Button>
			</DialogFooter>
		</>
	);
}

function Steps({
	onClose,
	section,
	sections,
}: {
	onClose: () => void;
	section: string | null;
	sections: readonly CollectionSection[];
}) {
	const [choices, setChoices] = useChoices(section);
	const [shown, setShown] = useState<Shown | null>(null);
	return shown ? (
		<PreviewStep
			onBack={() => setShown(null)}
			onStarted={onClose}
			shown={shown}
		/>
	) : (
		<ChoicesStep
			choices={choices}
			onChange={setChoices}
			onNext={setShown}
			sections={sections}
		/>
	);
}

/** A drawer from the bottom on a phone, like every dialog. */
export function AutoSlotWindow({
	onClose,
	opening,
	sections,
}: {
	onClose: () => void;
	/** Null: closed. */
	opening: AutoSlotOpening | null;
	/** The sections of the player's own book. */
	sections: readonly CollectionSection[];
}) {
	// The last one stays while the window closes.
	const [last, setLast] = useState(opening);
	if (opening && opening !== last) {
		setLast(opening);
	}
	return (
		<Dialog
			onOpenChange={(open) => (open ? null : onClose())}
			open={opening !== null}
		>
			<DialogContent className="sm:max-w-2xl">
				<Steps
					onClose={onClose}
					section={last?.section ?? null}
					sections={sections}
				/>
			</DialogContent>
		</Dialog>
	);
}
