"use client";

import { BAN_APPEAL_TEXT_MAX } from "@hype/contracts/ban-appeal";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { toast } from "@/lib/toast";
import { appealReplyKey, EMPTY_REPLY } from "./ban-appeal-unsent";
import { SendError } from "./send-error";
import { banAppealError, useBanAppealSubmit } from "./use-ban-appeal-submit";

/** The answer box under an open appeal. Plain text: uploads stay locked. */
export function BanAppealReply({
	number,
	token,
}: {
	number: number;
	token?: string;
}) {
	// An appeal has one player, so its number keeps accounts apart.
	const [{ message }, setDraft, clearDraft] = useSessionDraft(
		appealReplyKey(number),
		EMPTY_REPLY
	);
	const form = useFormErrors();
	const reply = useBanAppealSubmit<
		{ message: string; number: number; token?: string },
		{ number: number }
	>("/api/core/bans/appeal/replies", (_result, sent) => {
		// What was typed while the reply was sent stays, for the next one.
		if (sent.message === message) {
			// Both: the box may close now, before an empty draft is saved.
			clearDraft();
			setDraft(EMPTY_REPLY);
		}
		toast.success("Your reply has been sent.");
	});

	return (
		<form
			className="space-y-2"
			noValidate
			onSubmit={form.onSubmit(
				() => reply.mutate({ message, number, token }),
				() => ({
					"ban-appeal-reply": message.trim() ? null : "Write a reply first.",
				})
			)}
		>
			<Label htmlFor="ban-appeal-reply">Reply to staff</Label>
			<Textarea
				id="ban-appeal-reply"
				maxLength={BAN_APPEAL_TEXT_MAX}
				onChange={(e) => {
					setDraft({ message: e.target.value });
					form.clear("ban-appeal-reply");
				}}
				placeholder="Answer a question or add something staff should check."
				rows={4}
				value={message}
				{...form.invalid("ban-appeal-reply")}
			/>
			{form.error("ban-appeal-reply")}
			<SendError error={reply.error} say={banAppealError} />
			<div className="flex justify-end">
				<Button busy={reply.isPending} size="sm" type="submit">
					{reply.isPending ? "Sending…" : "Send reply"}
				</Button>
			</div>
		</form>
	);
}
