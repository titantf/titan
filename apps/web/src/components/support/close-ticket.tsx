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
	AlertDialogTrigger,
} from "@hype/ui/components/alert-dialog";
import { Button } from "@hype/ui/components/button";
import { useState } from "react";

import { useSubmit } from "@/components/support/use-submit";
import { ApiError, api } from "@/lib/api-client";

/** Whose routes a ticket is answered on: its owner's, or those of staff. */
export type TicketMode = "user" | "staff";

export const ticketPath = (mode: TicketMode, number: number) =>
	mode === "staff"
		? `/api/support/admin/tickets/${number}`
		: `/api/support/tickets/${number}`;

/** The player answered after the page was loaded: the server kept it open. */
export const isNewAnswer = (error: unknown): boolean =>
	error instanceof ApiError && error.code === "NEW_ANSWER";

const closePath = (mode: TicketMode, number: number, seen?: number) => {
	const path = `${ticketPath(mode, number)}/close`;
	return mode === "staff" && seen !== undefined ? `${path}?seen=${seen}` : path;
};

/** Closes a ticket without a reply, after a question. */
export function CloseTicketButton({
	className,
	mode,
	name,
	number,
	onClosed,
	onNewAnswer,
	seen,
	variant = "ghost",
}: {
	className?: string;
	mode: TicketMode;
	/** What it is called on the page: a ticket, a report. */
	name: string;
	number: number;
	onClosed: () => void;
	/** Staff: the player answered in the meantime, load the conversation again. */
	onNewAnswer?: () => void;
	/** Staff: the player's answers on the page (`answersSeen`). */
	seen?: number | undefined;
	variant?: "ghost" | "outline";
}) {
	const [open, setOpen] = useState(false);
	const close = useSubmit(() => api.post(closePath(mode, number, seen)), {
		onSuccess: () => {
			setOpen(false);
			onClosed();
		},
		success: `The ${name} has been closed.`,
	});
	const send = () =>
		close.mutate(undefined, {
			onError: (error) => {
				if (isNewAnswer(error)) {
					// Out of the way of the answer that has to be read first.
					setOpen(false);
					onNewAnswer?.();
				}
			},
		});
	return (
		<AlertDialog onOpenChange={setOpen} open={open}>
			<AlertDialogTrigger
				render={
					<Button
						busy={close.isPending}
						className={className}
						variant={variant}
					/>
				}
			>
				Close {name}
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>
						Close {name} #{number}?
					</AlertDialogTitle>
					<AlertDialogDescription>
						It can be reopened at any time by adding a reply.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction busy={close.isPending} onClick={send}>
						Close {name}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
