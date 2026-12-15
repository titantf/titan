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
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { api } from "@/lib/api-client";
import { useSubmit } from "./use-submit";

/**
 * Reply / close controls. `mode="user"` hits /api/support/tickets/:n,
 * `mode="staff"` hits /api/support/admin/tickets/:n (adds "Post & Close").
 */
export function TicketReplyBox({
	number,
	status,
	mode,
}: {
	number: number;
	status: number;
	mode: "user" | "staff";
}) {
	const router = useRouter();
	const [message, setMessage] = useState("");
	const base =
		mode === "staff"
			? `/api/support/admin/tickets/${number}`
			: `/api/support/tickets/${number}`;
	const reply = useSubmit(
		(body: { close?: boolean }) =>
			api.post(`${base}/replies`, {
				message,
				...(mode === "staff" && body.close ? { close: true } : {}),
			}),
		{
			onSuccess: () => {
				setMessage("");
				router.refresh();
			},
			success: "Your reply has been posted.",
		}
	);
	const close = useSubmit(() => api.post(`${base}/close`), {
		onSuccess: () => router.refresh(),
		success: "The ticket has been closed.",
	});
	const empty = message.trim().length === 0;

	return (
		<div className="space-y-3">
			<MarkdownEditor
				maxLength={8000}
				onChange={setMessage}
				placeholder={
					status === 0 ? "Reply to reopen this ticket…" : "Leave a reply…"
				}
				rows={5}
				value={message}
			/>
			<div className="flex flex-wrap items-center justify-end gap-2">
				{status === 0 ? null : (
					<AlertDialog>
						<AlertDialogTrigger
							render={
								<Button
									className="mr-auto"
									disabled={close.isPending}
									variant="ghost"
								/>
							}
						>
							Close ticket
						</AlertDialogTrigger>
						<AlertDialogContent>
							<AlertDialogHeader>
								<AlertDialogTitle>Close ticket #{number}?</AlertDialogTitle>
								<AlertDialogDescription>
									It can be reopened at any time by adding a reply.
								</AlertDialogDescription>
							</AlertDialogHeader>
							<AlertDialogFooter>
								<AlertDialogCancel>Cancel</AlertDialogCancel>
								<AlertDialogAction onClick={() => close.mutate(undefined)}>
									Close ticket
								</AlertDialogAction>
							</AlertDialogFooter>
						</AlertDialogContent>
					</AlertDialog>
				)}
				{mode === "staff" ? (
					<Button
						disabled={empty || reply.isPending}
						onClick={() => reply.mutate({ close: true })}
						variant="outline"
					>
						Post & close
					</Button>
				) : null}
				<Button
					disabled={empty || reply.isPending}
					onClick={() => reply.mutate({})}
				>
					{reply.isPending ? "Posting…" : "Post reply"}
				</Button>
			</div>
		</div>
	);
}
