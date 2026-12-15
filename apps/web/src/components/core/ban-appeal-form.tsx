"use client";

import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

const MIN_LENGTH = 20;

/**
 * Sign-in-free ban appeal: a banned player can not hold a session, so the
 * ban token from the refused Steam sign-in authorizes one "Appeal a Ban"
 * support ticket.
 */
export function BanAppealForm({
	appeal,
	token,
}: {
	appeal: { number: number; statusLabel: string } | null;
	token: string;
}) {
	const [message, setMessage] = useState("");
	const [sent, setSent] = useState(appeal);
	const form = useFormErrors();
	const mutation = useMutation({
		mutationFn: () =>
			api.post<{ created: boolean; number: number }>("/api/core/bans/appeal", {
				message,
				token,
			}),
		onSuccess: (res) => {
			setSent({ number: res.number, statusLabel: "Open" });
			toast.success(
				res.created
					? `Appeal #${res.number} sent.`
					: `Appeal #${res.number} is already open.`
			);
		},
	});

	if (sent && sent.statusLabel !== "Closed") {
		return (
			<p className="rounded-md border px-3 py-2 text-sm" role="status">
				Appeal #{sent.number} is {sent.statusLabel.toLowerCase()}. Staff vote on
				it, and the staff member who banned you can't vote. The result is posted
				on your ticket and emailed to you; once the ban is lifted you can read
				it under Tickets.
			</p>
		);
	}

	return (
		<form
			className="space-y-2 text-left"
			noValidate
			onSubmit={form.onSubmit(
				() => mutation.mutate(),
				() => ({
					"ban-appeal":
						message.trim().length >= MIN_LENGTH
							? null
							: `Use at least ${MIN_LENGTH} characters.`,
				})
			)}
		>
			<Label htmlFor="ban-appeal">Appeal this ban</Label>
			<Textarea
				id="ban-appeal"
				maxLength={8000}
				onChange={(e) => {
					setMessage(e.target.value);
					form.clear("ban-appeal");
				}}
				placeholder="Why is this ban wrong? Include anything staff should check."
				rows={5}
				value={message}
				{...form.invalid("ban-appeal")}
			/>
			{form.error("ban-appeal")}
			<p className="text-muted-foreground text-xs">
				A staff vote decides every appeal. The staff member who banned you can't
				vote on it.
			</p>
			<Button disabled={mutation.isPending} size="sm" type="submit">
				{mutation.isPending ? "Sending…" : "Send appeal"}
			</Button>
		</form>
	);
}
