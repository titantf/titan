"use client";

import { Button } from "@hype/ui/components/button";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDialogGuard } from "@/components/site/route-dialog/context";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import {
	CloseTicketButton,
	type TicketMode,
	ticketPath,
} from "@/components/support/close-ticket";
import { useSubmit } from "@/components/support/use-submit";
import { api } from "@/lib/api-client";

/**
 * Reply / close controls. `mode="user"` hits /api/support/tickets/:n,
 * `mode="staff"` hits /api/support/admin/tickets/:n (adds "Post & Close").
 */
export function TicketReplyBox({
	name = "ticket",
	number,
	onChanged,
	status,
	mode,
}: {
	/** What is replied to, on pages that are not about tickets. */
	name?: string;
	number: number;
	/** Reloads what the page itself does not, such as a card in a list. */
	onChanged?: () => void;
	status: number;
	mode: TicketMode;
}) {
	const router = useRouter();
	const [message, setMessage] = useState("");
	const changed = () => {
		onChanged?.();
		router.refresh();
	};
	const reply = useSubmit(
		(body: { close?: boolean }) =>
			api.post(`${ticketPath(mode, number)}/replies`, {
				message,
				...(mode === "staff" && body.close ? { close: true } : {}),
			}),
		{
			onSuccess: () => {
				setMessage("");
				changed();
			},
			success: "Your reply has been posted.",
		}
	);
	const empty = message.trim().length === 0;
	useDialogGuard({ busy: reply.isPending, dirty: !empty });

	return (
		<div className="space-y-3">
			<MarkdownEditor
				maxLength={8000}
				onChange={setMessage}
				placeholder={
					status === 0 ? `Reply to reopen this ${name}…` : "Leave a reply…"
				}
				rows={5}
				value={message}
			/>
			<div className="flex flex-wrap items-center justify-end gap-2">
				{status === 0 ? null : (
					<CloseTicketButton
						className="mr-auto pointer-coarse:h-11 max-sm:h-11"
						mode={mode}
						name={name}
						number={number}
						onClosed={changed}
					/>
				)}
				{mode === "staff" ? (
					<Button
						busy={reply.isPending}
						className="pointer-coarse:h-11 max-sm:h-11"
						disabled={empty}
						onClick={() => reply.mutate({ close: true })}
						variant="outline"
					>
						Post & close
					</Button>
				) : null}
				<Button
					busy={reply.isPending}
					className="pointer-coarse:h-11 max-sm:h-11"
					disabled={empty}
					onClick={() => reply.mutate({})}
				>
					{reply.isPending ? "Posting…" : "Post reply"}
				</Button>
			</div>
		</div>
	);
}
