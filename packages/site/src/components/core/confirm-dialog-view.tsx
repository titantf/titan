"use client";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";
import type { ReactNode, RefObject } from "react";

import { withCurrency } from "@/components/core/currency-amount";

import { HoldButton } from "./micro/hold-button";

/** An amount in a text ("Buy for 3,000 gems") shows as its icon and number. */
export interface ConfirmDialogText {
	/** A picture of what will change, between the text and the buttons. */
	body?: ReactNode;
	/** For a question about cancelling: "Keep quest" beside "Cancel quest". */
	cancelLabel?: string;
	/** Something in `body` has to be filled in or ticked first. */
	confirmDisabled?: boolean;
	confirmLabel?: string;
	description?: ReactNode;
	destructive?: boolean;
	/** The confirm button must be held down (for what can't be undone). */
	hold?: boolean;
	/** What to do first ("Get gems"), in place of a confirm that can't work. */
	instead?: ReactNode;
	title: ReactNode;
}

/**
 * The confirmation dialog itself, a chunk of its own: confirm-button.tsx
 * loads it the first time a confirmation opens.
 */
export function ConfirmDialogView({
	body,
	cancelLabel = "Cancel",
	confirmDisabled = false,
	confirmLabel = "Confirm",
	description,
	destructive = false,
	finalFocus,
	hold = false,
	instead,
	onConfirm,
	open,
	setOpen,
	title,
}: ConfirmDialogText & {
	/** Where focus goes on close (the trigger); the focused element if unset. */
	finalFocus?: RefObject<HTMLElement | null>;
	onConfirm: () => void;
	open: boolean;
	setOpen: (open: boolean) => void;
}) {
	const confirm = () => {
		setOpen(false);
		onConfirm();
	};
	const button = hold ? (
		<HoldButton
			disabled={confirmDisabled}
			onConfirm={confirm}
			variant={destructive ? "destructive" : "default"}
		>
			{withCurrency(`Hold to ${confirmLabel.toLowerCase()}`)}
		</HoldButton>
	) : (
		<AlertDialogAction
			disabled={confirmDisabled}
			onClick={confirm}
			variant={destructive ? "destructive" : "default"}
		>
			{withCurrency(confirmLabel)}
		</AlertDialogAction>
	);
	return (
		<AlertDialog onOpenChange={setOpen} open={open}>
			<AlertDialogContent finalFocus={finalFocus}>
				<AlertDialogHeader>
					<AlertDialogTitle>{withCurrency(title)}</AlertDialogTitle>
					{description ? (
						<AlertDialogDescription>
							{withCurrency(description)}
						</AlertDialogDescription>
					) : null}
				</AlertDialogHeader>
				{body}
				<AlertDialogFooter>
					<AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
					{instead ?? button}
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
