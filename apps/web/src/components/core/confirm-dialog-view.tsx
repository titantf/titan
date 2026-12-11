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

import { HoldButton } from "./micro/hold-button";

export interface ConfirmDialogText {
	/** A picture of what will change, between the text and the buttons. */
	body?: ReactNode;
	confirmLabel?: string;
	description?: ReactNode;
	destructive?: boolean;
	/** The confirm button must be held down (for what can't be undone). */
	hold?: boolean;
	title: ReactNode;
}

/**
 * The confirmation dialog itself, a chunk of its own: confirm-button.tsx
 * loads it the first time a confirmation opens.
 */
export function ConfirmDialogView({
	body,
	confirmLabel = "Confirm",
	description,
	destructive = false,
	finalFocus,
	hold = false,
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
	return (
		<AlertDialog onOpenChange={setOpen} open={open}>
			<AlertDialogContent finalFocus={finalFocus}>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					{description ? (
						<AlertDialogDescription>{description}</AlertDialogDescription>
					) : null}
				</AlertDialogHeader>
				{body}
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					{hold ? (
						<HoldButton
							onConfirm={confirm}
							variant={destructive ? "destructive" : "default"}
						>
							Hold to {confirmLabel.toLowerCase()}
						</HoldButton>
					) : (
						<AlertDialogAction
							onClick={confirm}
							variant={destructive ? "destructive" : "default"}
						>
							{confirmLabel}
						</AlertDialogAction>
					)}
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
