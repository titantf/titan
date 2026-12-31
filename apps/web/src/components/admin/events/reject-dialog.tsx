"use client";

import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useId, useState } from "react";

import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { useDialogAnswer } from "@/hooks/use-dialog-answer";
import { useFormErrors } from "@/hooks/use-form-errors";

/**
 * Reject a pending event or remove a public one: asks why (the host is told,
 * and the staff log keeps it) and, for a series, whether every date goes.
 * Same rules as the shared ReasonDialog, plus the series checkbox.
 */
export function RejectEventDialog({
	dates,
	onConfirm,
	onOpenChange,
	open,
	pending,
	title,
}: {
	/** Dates in the series; 0 or 1 for a single event (no checkbox). */
	dates: number;
	onConfirm: (reason: string, all: boolean) => unknown;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	/** The event waits for review (reject) or is already public (remove). */
	pending: boolean;
	title: string;
}) {
	const id = useId();
	const reasonId = `reason-${id}`;
	const [reason, setReason] = useState("");
	const [all, setAll] = useState(true);
	const form = useFormErrors();
	const { busy, forget, wait } = useDialogAnswer();
	const series = dates > 1;
	const verb = pending ? "Reject" : "Remove";

	const setOpen = (next: boolean) => {
		onOpenChange(next);
		if (!next) {
			forget();
			setReason("");
			setAll(true);
		}
	};

	return (
		<Dialog
			onOpenChange={(next) => {
				// While it is sent only Cancel closes it (see ReasonDialog).
				if (next || !busy) {
					setOpen(next);
				}
			}}
			open={open}
		>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => {
							if (!busy) {
								wait(onConfirm(reason.trim(), series && all), () =>
									setOpen(false)
								);
							}
						},
						() => ({
							[reasonId]:
								reason.trim().length >= MIN_REASON_LENGTH
									? null
									: "Give a reason. The host reads it.",
						})
					)}
				>
					<DialogHeader>
						<DialogTitle>
							{verb} “{title}”?
						</DialogTitle>
						<DialogDescription>
							{pending
								? "The event does not go on the calendar. The host is told why and gets back the gems they paid for it."
								: "Takes the event off the calendar for everyone. The host is told why."}{" "}
							You can restore it later.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={reasonId}>Reason</FieldLabel>
						<Textarea
							id={reasonId}
							maxLength={500}
							onChange={(e) => {
								setReason(e.target.value);
								form.clear(reasonId);
							}}
							rows={3}
							value={reason}
							{...form.invalid(reasonId)}
						/>
						{form.error(reasonId)}
					</Field>
					{series ? (
						<Label className="flex items-start gap-2.5 rounded-lg bg-tint p-3 font-normal">
							<Checkbox
								checked={all}
								className="mt-0.5"
								onCheckedChange={(checked) => setAll(checked === true)}
							/>
							<span className="leading-snug">
								All dates in this series
								<span className="block text-muted-foreground text-xs">
									{all
										? `All ${dates} dates are removed.`
										: `Only the first date is removed. The other ${dates - 1} stay as they are${pending ? ", and gems paid for the event come back only when no date is left" : ""}.`}
								</span>
							</span>
						</Label>
					) : null}
					<DialogFooter>
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="secondary"
						>
							Cancel
						</Button>
						<Button busy={busy} type="submit" variant="destructive">
							{verb} event
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
