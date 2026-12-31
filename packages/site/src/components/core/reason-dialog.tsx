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
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import { type ReactElement, type ReactNode, useId, useState } from "react";

import { useDialogAnswer } from "@/hooks/use-dialog-answer";
import { useFormErrors } from "@/hooks/use-form-errors";

/** Shortest reason the API accepts (`staffReasonSchema`). */
export const MIN_REASON_LENGTH = 3;

/**
 * Confirmation for a consequential staff action that also asks why (stored
 * in the staff audit log). `onConfirm(reason)` runs only with a reason of at
 * least MIN_REASON_LENGTH characters; a promise it returns keeps the dialog
 * open until it went through, so a refused request leaves the text where it
 * was. `label` and `emptyError` are for a note that is not a reason; `tick` is
 * something the staff member must tick as well.
 */
export function ReasonDialog({
	children,
	confirmLabel = "Confirm",
	description,
	destructive = false,
	emptyError = "Give a reason for the audit log.",
	label = "Reason",
	onConfirm,
	onOpenChange,
	open,
	tick,
	title,
	trigger,
}: {
	children?: ReactNode;
	confirmLabel?: string;
	description?: ReactNode;
	destructive?: boolean;
	emptyError?: string;
	label?: string;
	onConfirm: (reason: string) => unknown;
	onOpenChange?: (open: boolean) => void;
	open?: boolean;
	tick?: string;
	title: ReactNode;
	trigger?: ReactElement;
}) {
	const id = useId();
	const fieldId = `reason-${id}`;
	const tickId = `tick-${id}`;
	const [ownOpen, setOwnOpen] = useState(false);
	const [reason, setReason] = useState("");
	const [ticked, setTicked] = useState(false);
	const form = useFormErrors();
	const { busy, forget, wait } = useDialogAnswer();
	const isOpen = open ?? ownOpen;
	const setOpen = (next: boolean) => {
		setOwnOpen(next);
		onOpenChange?.(next);
		if (!next) {
			forget();
			setReason("");
			setTicked(false);
		}
	};
	const submit = form.onSubmit(
		() => {
			if (!busy) {
				wait(onConfirm(reason.trim()), () => setOpen(false));
			}
		},
		() => ({
			[fieldId]: reason.trim().length >= MIN_REASON_LENGTH ? null : emptyError,
			[tickId]: tick && !ticked ? "Tick this to go on." : null,
		})
	);
	return (
		<Dialog
			onOpenChange={(next) => {
				// While it is sent only Cancel closes it: a tap beside it may be one
				// on the two-step question the server asked for this very request.
				if (next || !busy) {
					setOpen(next);
				}
			}}
			open={isOpen}
		>
			{trigger ? (
				<DialogTrigger render={trigger}>{children}</DialogTrigger>
			) : null}
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={(e) => {
						// Opened from inside another form, React hands this on to it.
						e.stopPropagation();
						submit(e);
					}}
				>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						{description ? (
							<DialogDescription>{description}</DialogDescription>
						) : null}
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
						<Textarea
							id={fieldId}
							maxLength={500}
							onChange={(e) => {
								setReason(e.target.value);
								form.clear(fieldId);
							}}
							rows={3}
							value={reason}
							{...form.invalid(fieldId)}
						/>
						{form.error(fieldId)}
					</Field>
					{tick ? (
						<div className="space-y-1">
							<label
								className="flex items-center gap-2 text-sm"
								htmlFor={tickId}
							>
								<Checkbox
									checked={ticked}
									id={tickId}
									onCheckedChange={(next) => {
										setTicked(next === true);
										form.clear(tickId);
									}}
									{...form.invalid(tickId)}
								/>
								{tick}
							</label>
							{form.error(tickId)}
						</div>
					) : null}
					<DialogFooter>
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button
							busy={busy}
							type="submit"
							variant={destructive ? "destructive" : "default"}
						>
							{confirmLabel}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
