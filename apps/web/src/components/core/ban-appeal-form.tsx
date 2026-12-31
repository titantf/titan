"use client";

import {
	BAN_APPEAL_TEXT_MAX,
	BAN_APPEAL_TEXT_MIN,
} from "@hype/contracts/ban-appeal";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { draftKey } from "@/lib/form-draft";
import { toast } from "@/lib/toast";
import { keepUnsentAppeal } from "./ban-appeal-unsent";
import { SendError } from "./send-error";
import { banAppealError, useBanAppealSubmit } from "./use-ban-appeal-submit";

const EMPTY = { message: "" };

/**
 * Sends a ban appeal, one at a time (#1629). A banned player can not sign
 * in, so the ban token from the refused Steam sign-in authorizes it; a session
 * the ban locked out (#835) appeals for its own account without a token. Once
 * sent, the page shows it as a conversation (ban-appeal-thread.tsx). The text
 * stays in this tab until then: a new sign-in for an expired token loads the
 * page again.
 */
export function BanAppealForm({ token }: { token?: string }) {
	const { data: me } = useMe();
	// A ban token starts with the player's Steam ID, the same in every new one.
	const [{ message }, setDraft, clearDraft] = useSessionDraft(
		draftKey("ban-appeal", token?.split(".")[0] ?? me?.user.id),
		EMPTY
	);
	const form = useFormErrors();
	const appeal = useBanAppealSubmit<
		{ message: string; token?: string },
		{ created: boolean; number: number }
	>("/api/core/bans/appeal", (res) => {
		if (res.created) {
			clearDraft();
			toast.success(`Appeal #${res.number} sent.`);
			return;
		}
		// Opened in another tab or by staff in the meantime: this text was not sent.
		if (keepUnsentAppeal(res.number, message)) {
			clearDraft();
			toast.info(
				`Appeal #${res.number} is already open. Your text was not sent: it is in the reply box of that appeal.`
			);
		} else {
			toast.info(
				`Appeal #${res.number} is already open. Your text was not sent.`
			);
		}
	});

	return (
		<form
			className="space-y-2 text-left"
			noValidate
			onSubmit={form.onSubmit(
				() => appeal.mutate({ message, token }),
				() => ({
					"ban-appeal":
						message.trim().length >= BAN_APPEAL_TEXT_MIN
							? null
							: `Use at least ${BAN_APPEAL_TEXT_MIN} characters.`,
				})
			)}
		>
			<Label htmlFor="ban-appeal">Appeal this ban</Label>
			<Textarea
				id="ban-appeal"
				maxLength={BAN_APPEAL_TEXT_MAX}
				onChange={(e) => {
					setDraft({ message: e.target.value });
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
			<SendError error={appeal.error} say={banAppealError} />
			<Button busy={appeal.isPending} size="sm" type="submit">
				{appeal.isPending ? "Sending…" : "Send appeal"}
			</Button>
		</form>
	);
}
