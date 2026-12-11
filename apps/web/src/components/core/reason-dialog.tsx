"use client";

import { Button } from "@hype/ui/components/button";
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
import type { ReactElement, ReactNode } from "react";
import { useId, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";

/** Shortest reason the API accepts (`staffReasonSchema`). */
export const MIN_REASON_LENGTH = 3;

/**
 * Confirmation for a consequential staff action that also asks why (stored
 * in the staff audit log). `onConfirm(reason)` runs only with a reason of at
 * least MIN_REASON_LENGTH characters; the dialog closes on confirm.
 */
export function ReasonDialog({
	children,
	confirmLabel = "Confirm",
	description,
	destructive = false,
	onConfirm,
	onOpenChange,
	open,
	title,
	trigger,
}: {
	children?: ReactNode;
	confirmLabel?: string;
	description?: ReactNode;
	destructive?: boolean;
	onConfirm: (reason: string) => void;
	onOpenChange?: (open: boolean) => void;
	open?: boolean;
	title: ReactNode;
	trigger?: ReactElement;
}) {
	const id = useId();
	const fieldId = `reason-${id}`;
	const [ownOpen, setOwnOpen] = useState(false);
	const [reason, setReason] = useState("");
	const form = useFormErrors();
	const isOpen = open ?? ownOpen;
	const setOpen = (next: boolean) => {
		setOwnOpen(next);
		onOpenChange?.(next);
		if (!next) {
			setReason("");
		}
	};
	return (
		<Dialog onOpenChange={setOpen} open={isOpen}>
			{trigger ? (
				<DialogTrigger render={trigger}>{children}</DialogTrigger>
			) : null}
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => {
							const value = reason.trim();
							setOpen(false);
							onConfirm(value);
						},
						() => ({
							[fieldId]:
								reason.trim().length >= MIN_REASON_LENGTH
									? null
									: "Give a reason for the audit log.",
						})
					)}
				>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						{description ? (
							<DialogDescription>{description}</DialogDescription>
						) : null}
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={fieldId}>Reason</FieldLabel>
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
					<DialogFooter>
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button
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
