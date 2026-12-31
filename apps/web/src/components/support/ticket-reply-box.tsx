"use client";

import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useDialogGuard } from "@/components/site/route-dialog/context";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import {
	CloseTicketButton,
	isNewAnswer,
	type TicketMode,
	ticketPath,
} from "@/components/support/close-ticket";
import { ticketChanged } from "@/components/support/ticket-lists";
import { useSubmit } from "@/components/support/use-submit";
import { useKeptAttempt } from "@/hooks/use-kept-attempt";
import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { sendWithPictures } from "@/lib/picture-hold";

const EMPTY = { message: "" };

/**
 * Reply / close controls. `mode="user"` hits /api/support/tickets/:n,
 * `mode="staff"` hits /api/support/admin/tickets/:n (adds "Post & Close").
 * What is typed stays in this tab until it is posted, so signing in again or a
 * refresh keeps it.
 */
export function TicketReplyBox({
	name = "ticket",
	number,
	onChanged,
	onNewAnswer,
	seen,
	staleKey,
	status,
	mode,
}: {
	/** What is replied to, on pages that are not about tickets. */
	name?: string;
	number: number;
	/** Reloads what the page itself does not, such as a card in a list. */
	onChanged?: () => void;
	/** Loads a conversation that the page itself does not. */
	onNewAnswer?: () => void;
	/** Staff: the player's answers on the page (`answersSeen`). */
	seen?: number | undefined;
	/** Client data on the same page that shows the old state after a change. */
	staleKey?: readonly string[];
	status: number;
	mode: TicketMode;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const { data: me } = useMe();
	// The account that opened the box: the text stays theirs after a sign-out.
	const [userId] = useState(() => me?.user.id ?? "");
	const [{ message }, setDraft, clearDraft] = useSessionDraft(
		`titan:ticket-reply:${userId}:${number}`,
		EMPTY
	);
	// The same reply after a lost answer is posted once.
	const attempt = useKeptAttempt(
		`titan:ticket-reply-sent:${mode}:${userId}:${number}`
	);
	const changed = () => {
		onChanged?.();
		ticketChanged(queryClient, staleKey);
		router.refresh();
	};
	// Closing was refused: show the new answer, the typed text stays.
	const showNewAnswer = () => {
		onNewAnswer?.();
		router.refresh();
	};
	const reply = useSubmit(
		({ close }: { close?: boolean }) => {
			const body = {
				message,
				...(mode === "staff" && close ? { close: true, seen } : {}),
			};
			return attempt.send(body, (init) =>
				api.post(`${ticketPath(mode, number)}/replies`, body, init)
			);
		},
		{
			onSuccess: () => {
				// Both: the box may close now, before an empty draft is saved.
				clearDraft();
				setDraft(EMPTY);
				changed();
			},
			success: "Your reply has been posted.",
		}
	);
	const box = useRef<HTMLDivElement>(null);
	const post = (body: { close?: boolean }) =>
		sendWithPictures(box.current, () =>
			reply.mutate(body, {
				onError: (error) => {
					if (isNewAnswer(error)) {
						showNewAnswer();
					}
				},
			})
		);
	const empty = message.trim().length === 0;
	useDialogGuard({ busy: reply.isPending, dirty: !empty });

	return (
		<div className="space-y-3" data-picture-box ref={box}>
			{/* On its way: words typed now would be gone when the box empties. */}
			<div inert={reply.isPending}>
				<MarkdownEditor
					maxLength={8000}
					onChange={(next) => setDraft({ message: next })}
					placeholder={
						status === 0 ? `Reply to reopen this ${name}…` : "Leave a reply…"
					}
					rows={5}
					value={message}
				/>
			</div>
			<div className="flex flex-wrap items-center justify-end gap-2">
				{status === 0 ? null : (
					<CloseTicketButton
						className="mr-auto pointer-coarse:h-11 max-sm:h-11"
						mode={mode}
						name={name}
						number={number}
						onClosed={changed}
						onNewAnswer={showNewAnswer}
						seen={seen}
					/>
				)}
				{mode === "staff" ? (
					<Button
						busy={reply.isPending}
						className="pointer-coarse:h-11 max-sm:h-11"
						disabled={empty}
						onClick={() => post({ close: true })}
						variant="outline"
					>
						Post & close
					</Button>
				) : null}
				<Button
					busy={reply.isPending}
					className="pointer-coarse:h-11 max-sm:h-11"
					disabled={empty}
					onClick={() => post({})}
				>
					{reply.isPending ? "Posting…" : "Post reply"}
				</Button>
			</div>
		</div>
	);
}
