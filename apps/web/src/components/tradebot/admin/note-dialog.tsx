"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Textarea } from "@hype/ui/components/textarea";
import type { ReactNode } from "react";

import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";

/**
 * Staff action on one order or payment that needs a written note. The
 * confirm button stays disabled until the note has MIN_REASON_LENGTH
 * characters; the parent closes the dialog once the request succeeded.
 * `intro` sits above the note, `children` below it.
 */
export function NoteDialog({
	children,
	confirmLabel,
	description,
	destructive = false,
	disabled,
	intro,
	note,
	noteLabel,
	notePlaceholder = noteLabel,
	onClose,
	onConfirm,
	onNoteChange,
	open,
	title,
}: {
	children?: ReactNode;
	confirmLabel: string;
	description: ReactNode;
	destructive?: boolean;
	/** Pending request or an invalid extra field. */
	disabled: boolean;
	intro?: ReactNode;
	note: string;
	noteLabel: string;
	notePlaceholder?: string;
	onClose: () => void;
	onConfirm: () => void;
	onNoteChange: (note: string) => void;
	open: boolean;
	title: ReactNode;
}) {
	return (
		<Dialog onOpenChange={(next) => (next ? null : onClose())} open={open}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				{intro}
				<Textarea
					aria-label={noteLabel}
					onChange={(e) => onNoteChange(e.target.value)}
					placeholder={notePlaceholder}
					value={note}
				/>
				{children}
				<DialogFooter>
					<Button
						disabled={note.trim().length < MIN_REASON_LENGTH || disabled}
						onClick={onConfirm}
						variant={destructive ? "destructive" : "default"}
					>
						{confirmLabel}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
