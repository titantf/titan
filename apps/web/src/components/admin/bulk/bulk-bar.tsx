"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
// The shared parts of an admin list with bulk actions (#785): the page and
// row checkboxes, the "select all N matching" line, and the action bar. On a
// computer the bar sits under the list with a button per action; on a phone
// it is a slim bar whose Actions button opens a bottom drawer of big rows.
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { ChevronUpIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { measureBottomBar } from "@/components/site/bottom-bar";
import { countLabel } from "@/lib/format";

import type { BulkSelection } from "./use-bulk-selection";

export interface BulkAction<T extends string> {
	destructive?: boolean;
	/** Not for this selection; the hint says why. */
	disabled?: boolean;
	/** Shown in the phone drawer under the label. */
	hint?: string;
	icon: ReactNode;
	id: T;
	label: string;
}

/** Header checkbox: ticks or clears every row on the page. */
export function SelectPageCheckbox({
	selection,
	disabled,
}: {
	selection: BulkSelection;
	disabled?: boolean;
}) {
	return (
		<Checkbox
			aria-label="Select all on this page"
			checked={selection.page === "all"}
			disabled={disabled}
			indeterminate={selection.page === "some"}
			onCheckedChange={(checked) => selection.setPage(checked === true)}
		/>
	);
}

export function RowCheckbox({
	selection,
	id,
	label,
	disabled,
}: {
	selection: BulkSelection;
	id: string;
	/** What the row is, for screen readers ("Ticket #12"). */
	label: string;
	disabled?: boolean;
}) {
	return (
		<Checkbox
			aria-label={`Select ${label}`}
			checked={selection.isPicked(id)}
			disabled={disabled}
			onCheckedChange={(checked) => selection.toggle(id, checked === true)}
		/>
	);
}

/**
 * Under a fully ticked page: offer every row the filter matches (up to
 * `max`), or say they are all selected.
 */
export function SelectAllMatching({
	selection,
	max,
	noun,
	pageSize,
}: {
	selection: BulkSelection;
	max: number;
	noun: string;
	pageSize: number;
}) {
	if (selection.page !== "all" || selection.total <= pageSize) {
		return null;
	}
	let body: ReactNode;
	if (selection.allMatching) {
		body = (
			<>
				All {countLabel(selection.total, `matching ${noun}`)} are selected.
				<Button
					className="h-auto px-1 py-0"
					onClick={selection.clear}
					size="sm"
					variant="link"
				>
					Clear selection
				</Button>
			</>
		);
	} else if (selection.total > max) {
		body = `All ${selection.ids.length} on this page are selected. ${selection.total} match the filter; one action takes at most ${max}, so narrow the search to act on all of them.`;
	} else {
		body = (
			<>
				All {selection.ids.length} on this page are selected.
				<Button
					className="h-auto px-1 py-0"
					onClick={selection.selectAllMatching}
					size="sm"
					variant="link"
				>
					Select all {countLabel(selection.total, `matching ${noun}`)}
				</Button>
			</>
		);
	}
	return (
		<p className="rounded-lg bg-tint px-3 py-2 text-center text-sm">{body}</p>
	);
}

/**
 * Shown while rows are selected. Stays in view at the bottom of the screen
 * (above the phone tab bar below `md`), over the rows: its background is solid,
 * and what floats in the corner stands above it (site/corner.css).
 */
export function BulkActionBar<T extends string>({
	selection,
	actions,
	busy,
	noun,
	onAction,
}: {
	selection: BulkSelection;
	actions: readonly BulkAction<T>[];
	busy?: boolean;
	noun: string;
	onAction: (action: T) => void;
}) {
	const phone = useIsMobile();
	const [drawer, setDrawer] = useState(false);
	if (selection.count === 0) {
		return null;
	}
	const counted = `${countLabel(selection.count, noun)} selected`;
	const run = (action: T) => {
		setDrawer(false);
		onAction(action);
	};
	return (
		<div
			aria-label={`Actions for the selected ${noun}s`}
			className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-xl bg-popover p-2 pl-3 shadow-lg md:bottom-3"
			data-bottom-bar=""
			ref={measureBottomBar}
			role="toolbar"
		>
			<span className="mr-auto font-medium text-sm tabular-nums">
				{counted}
			</span>
			{phone ? (
				<Button
					busy={busy}
					onClick={() => setDrawer(true)}
					size="sm"
					variant="secondary"
				>
					Actions <ChevronUpIcon />
				</Button>
			) : (
				actions.map((a) => (
					<Button
						busy={busy}
						disabled={a.disabled}
						key={a.id}
						onClick={() => run(a.id)}
						size="sm"
						title={a.disabled ? a.hint : undefined}
						variant={a.destructive ? "destructive" : "secondary"}
					>
						{a.icon}
						{a.label}
					</Button>
				))
			)}
			<Button
				aria-label="Clear selection"
				onClick={selection.clear}
				size="icon-sm"
				variant="ghost"
			>
				<XIcon />
			</Button>
			{phone ? (
				<BottomSheet
					aside={
						<span className="font-normal text-muted-foreground text-sm">
							{counted}
						</span>
					}
					onOpenChange={setDrawer}
					open={drawer}
					title="Actions"
				>
					<SheetBody className="px-2 pb-4">
						<ul className="space-y-1">
							{actions.map((a) => (
								<li key={a.id}>
									<button
										className={cn(
											"flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left active:bg-muted disabled:opacity-50 [&_svg]:size-5",
											a.destructive ? "text-destructive" : null
										)}
										disabled={a.disabled}
										onClick={() => run(a.id)}
										type="button"
									>
										{a.icon}
										<span className="min-w-0">
											<span className="block font-medium">{a.label}</span>
											{a.hint ? (
												<span className="block text-muted-foreground text-xs">
													{a.hint}
												</span>
											) : null}
										</span>
									</button>
								</li>
							))}
						</ul>
					</SheetBody>
				</BottomSheet>
			) : null}
		</div>
	);
}
