"use client";

import type { EndSubscriptionResult } from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Field,
	FieldDescription,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toastError } from "@/components/commerce/use-api-error";
import { DateField } from "@/components/core/date-field";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";
import { zonePlace } from "@/lib/zone";

import {
	GIFT_CHOICES,
	type GiftChoice,
	giftEnd,
	giftOf,
	untilProblem,
} from "./plus-gift";

const UNTIL_FIELD = "plus-gift-until";
const REASON_FIELD = "plus-gift-reason";

/** Where Titan+ ends with this choice, in one line. */
function endPreview(
	choice: GiftChoice,
	untilIso: string | null,
	currentEnd: string | null
) {
	const gift = giftOf(choice, untilIso);
	if (!gift) {
		return "Pick the day and time it ends.";
	}
	const end = giftEnd(gift, currentEnd);
	return end === "never"
		? "Titan+ never ends."
		: `Titan+ ends ${formatViewerDateTime(end)}.`;
}

/**
 * Give a player Titan+ or more of it (#1702): some days on top of what they
 * have, until a date, or for life, with a reason for the staff log. Admins
 * only. It works on the site and in the game at once.
 */
export function PlusGrantDialog({
	currentEnd,
	name,
	onDone,
	onOpenChange,
	open,
	userId,
}: {
	/** When the player's running Titan+ ends; null without one. */
	currentEnd: string | null;
	name: string;
	onDone: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	userId: string;
}) {
	const attempt = useAttemptKey();
	const form = useFormErrors();
	const [choice, setChoice] = useState<GiftChoice>("30");
	const [reason, setReason] = useState("");
	const until = useZonedInput();
	const grant = useMutation({
		mutationFn: () => {
			const body = { gift: giftOf(choice, until.iso), reason: reason.trim() };
			return api.post<EndSubscriptionResult>(
				`/api/commerce/admin/subscribers/${userId}/grant`,
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			);
		},
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			toast.success(
				choice === "lifetime"
					? `${name} has Titan+ for life`
					: `${name} has Titan+ until ${formatViewerDateTime(res.plusUntil)}`
			);
			onOpenChange(false);
			onDone();
		},
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => grant.mutate(),
						() => ({
							[REASON_FIELD]:
								reason.trim().length >= MIN_REASON_LENGTH
									? null
									: "Give a reason for the audit log.",
							[UNTIL_FIELD]:
								choice === "until" ? untilProblem(until.iso, currentEnd) : null,
						})
					)}
				>
					<DialogHeader>
						<DialogTitle>
							{currentEnd
								? `Extend the Titan+ of ${name}`
								: `Give ${name} Titan+`}
						</DialogTitle>
						<DialogDescription>
							{currentEnd
								? `It ends ${formatViewerDateTime(currentEnd)} now. `
								: null}
							It works on the website and in the game at once. The player gets a
							notification, and the reason goes in the staff audit log.
						</DialogDescription>
					</DialogHeader>
					<FieldSet className="gap-2">
						<FieldLegend variant="label">How long</FieldLegend>
						<div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
							{GIFT_CHOICES.map(({ label, value }) => (
								<Button
									aria-pressed={value === choice}
									key={value}
									onClick={() => {
										setChoice(value);
										form.clear(UNTIL_FIELD);
									}}
									type="button"
									variant={value === choice ? "default" : "outline"}
								>
									{label}
								</Button>
							))}
						</div>
						<FieldDescription aria-live="polite" role="status">
							{endPreview(choice, until.iso, currentEnd)}
						</FieldDescription>
					</FieldSet>
					{choice === "until" ? (
						<Field>
							<FieldLabel htmlFor={UNTIL_FIELD}>
								Ends ({zonePlace(until.zone)})
							</FieldLabel>
							<DateField
								id={UNTIL_FIELD}
								kind="datetime"
								onChange={(typed) => {
									until.onChange(typed);
									form.clear(UNTIL_FIELD);
								}}
								value={until.value}
								{...form.invalid(UNTIL_FIELD)}
							/>
							{form.error(UNTIL_FIELD)}
						</Field>
					) : null}
					<Field>
						<FieldLabel htmlFor={REASON_FIELD}>Reason</FieldLabel>
						<Textarea
							id={REASON_FIELD}
							maxLength={500}
							onChange={(e) => {
								setReason(e.target.value);
								form.clear(REASON_FIELD);
							}}
							rows={3}
							value={reason}
							{...form.invalid(REASON_FIELD)}
						/>
						{form.error(REASON_FIELD)}
					</Field>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={grant.isPending} type="submit">
							{currentEnd ? "Extend Titan+" : "Give Titan+"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
