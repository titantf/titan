"use client";

import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { toast } from "@/lib/toast";
import { useBanAppealSubmit } from "./use-ban-appeal-submit";

const MIN_LENGTH = 20;

/**
 * Ban appeal, one "Appeal a Ban" support ticket. A banned player can not sign
 * in, so the ban token from the refused Steam sign-in authorizes it; a session
 * the ban locked out (#835) appeals for its own account without a token. Once
 * sent, the page shows it as a conversation (ban-appeal-thread.tsx).
 */
export function BanAppealForm({ token }: { token?: string }) {
	const [message, setMessage] = useState("");
	const form = useFormErrors();
	const appeal = useBanAppealSubmit<
		{ message: string; token?: string },
		{ created: boolean; number: number }
	>("/api/core/bans/appeal", (res) => {
		toast.success(
			res.created
				? `Appeal #${res.number} sent.`
				: `Appeal #${res.number} is already open.`
		);
	});

	return (
		<form
			className="space-y-2 text-left"
			noValidate
			onSubmit={form.onSubmit(
				() => appeal.mutate({ message, token }),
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
			<Button disabled={appeal.isPending} size="sm" type="submit">
				{appeal.isPending ? "Sending…" : "Send appeal"}
			</Button>
		</form>
	);
}
