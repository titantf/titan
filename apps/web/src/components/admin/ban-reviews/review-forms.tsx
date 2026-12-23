"use client";

import {
	BAN_LIFT_REASON_TEXT,
	BAN_REVIEW_LIMITS,
	type BanReviewDecideInput,
	type BanReviewDetail,
	type BanReviewVoteInput,
} from "@hype/contracts/ban-reviews";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useId, useState } from "react";

import { STAFF_QUEUES_KEY } from "@/components/admin/admin-sidebar";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { toastError } from "@/components/commerce/use-api-error";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { BAN_REVIEWS_KEY } from "./review-bits";

const MIN = BAN_REVIEW_LIMITS.minReason;

function Choice({
	id,
	value,
	title,
	children,
}: {
	id: string;
	value: string;
	title: string;
	children: ReactNode;
}) {
	return (
		<label
			className="flex cursor-pointer gap-3 rounded-xl bg-tint px-3.5 py-3 has-data-checked:bg-tint-strong"
			htmlFor={id}
		>
			<RadioGroupItem className="mt-0.5" id={id} value={value} />
			<span className="min-w-0">
				<span className="block font-medium text-sm">{title}</span>
				<span className="block text-muted-foreground text-xs">{children}</span>
			</span>
		</label>
	);
}

const falseBanValue = (falseBan: boolean) => (falseBan ? "false" : "other");

/**
 * With a lift: was the ban false, or is it lifted for another reason (#221)?
 * Nothing is picked beforehand, because a false ban gives the staff member who
 * issued it a strike.
 */
function LiftReasonChoice({
	id,
	onChange,
	value,
}: {
	id: string;
	onChange: (falseBan: boolean) => void;
	value: boolean | null;
}) {
	return (
		<RadioGroup
			aria-label="Why the ban is lifted"
			onValueChange={(next) => onChange(next === "false")}
			value={value === null ? null : falseBanValue(value)}
		>
			<Choice
				id={`${id}-false-ban`}
				title={BAN_LIFT_REASON_TEXT["false-ban"]}
				value="false"
			>
				The player did not deserve this ban. If the case ends this way, whoever
				issued it gets a strike.
			</Choice>
			<Choice
				id={`${id}-other`}
				title={BAN_LIFT_REASON_TEXT.other}
				value="other"
			>
				The ban was fair to give, for example a second chance or long enough
				served. Nobody gets a strike.
			</Choice>
		</RadioGroup>
	);
}

/** Refreshes the case, the lists and the console's queue counts. */
function useAfterChange(review: BanReviewDetail) {
	const queryClient = useQueryClient();
	return (next: BanReviewDetail) => {
		queryClient.setQueryData([...BAN_REVIEWS_KEY, "detail", review.id], next);
		queryClient.invalidateQueries({ queryKey: [...BAN_REVIEWS_KEY, "list"] });
		queryClient.invalidateQueries({ queryKey: STAFF_QUEUES_KEY });
	};
}

/** Lift or keep, with the reason every staff member will read. */
export function VoteForm({ review }: { review: BanReviewDetail }) {
	const id = useId();
	const attempt = useAttemptKey();
	const after = useAfterChange(review);
	const [choice, setChoice] = useState<BanReviewVoteInput["choice"] | null>(
		null
	);
	const [falseBan, setFalseBan] = useState<boolean | null>(null);
	const [reason, setReason] = useState("");
	const vote = useMutation({
		mutationFn: (body: BanReviewVoteInput) =>
			api.post<BanReviewDetail>(
				`/api/admin/ban-reviews/${review.id}/vote`,
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (next) => {
			attempt.reset();
			after(next);
			toast.success(
				next.status === "closed"
					? "Vote counted. Your vote decided the case."
					: "Vote counted."
			);
		},
	});
	const trimmed = reason.trim();
	const lifting = choice === "lift";
	const chosen = Boolean(choice) && !(lifting && falseBan === null);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (choice && chosen) {
			vote.mutate({
				choice,
				falseBan: lifting ? (falseBan ?? undefined) : undefined,
				reason: trimmed,
			});
		}
	};
	return (
		<Panel>
			<PanelTitle
				hint="Your vote and reason are shown to every staff member. You cannot change it later."
				title="Your vote"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				<RadioGroup
					aria-label="Your vote"
					onValueChange={(value) =>
						setChoice(value === "lift" ? "lift" : "uphold")
					}
					value={choice}
				>
					<Choice id={`${id}-uphold`} title="Keep the ban" value="uphold">
						The ban was fair and stays as it is.
					</Choice>
					<Choice id={`${id}-lift`} title="Lift the ban" value="lift">
						The ban ends for the player as soon as the vote is decided.
					</Choice>
				</RadioGroup>
				{lifting ? (
					<LiftReasonChoice id={id} onChange={setFalseBan} value={falseBan} />
				) : null}
				<Field>
					<FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
					<Textarea
						id={`${id}-reason`}
						maxLength={1000}
						minLength={MIN}
						onChange={(e) => setReason(e.target.value)}
						placeholder="What you checked and why you voted this way"
						required
						value={reason}
					/>
					<FieldDescription>At least {MIN} characters.</FieldDescription>
				</Field>
				<div className="flex justify-end">
					<Button
						disabled={!chosen || trimmed.length < MIN || vote.isPending}
						type="submit"
					>
						{vote.isPending ? "Voting…" : "Vote"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}

/**
 * Root decides without waiting for the vote. Every staff member is told, so
 * an override is never quiet.
 */
export function DecideForm({ review }: { review: BanReviewDetail }) {
	const id = useId();
	const attempt = useAttemptKey();
	const after = useAfterChange(review);
	const [outcome, setOutcome] = useState<
		BanReviewDecideInput["outcome"] | null
	>(null);
	const [falseBan, setFalseBan] = useState<boolean | null>(null);
	const [reason, setReason] = useState("");
	const decide = useMutation({
		mutationFn: (body: BanReviewDecideInput) =>
			api.post<BanReviewDetail>(
				`/api/admin/ban-reviews/${review.id}/decide`,
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (next) => {
			attempt.reset();
			after(next);
			toast.success(
				next.outcome === "lifted"
					? "Ban lifted. Staff were told."
					: "Ban kept. Staff were told."
			);
		},
	});
	const trimmed = reason.trim();
	const lifting = outcome === "lifted";
	const chosen = Boolean(outcome) && !(lifting && falseBan === null);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (outcome && chosen) {
			decide.mutate({
				falseBan: lifting ? (falseBan ?? undefined) : undefined,
				outcome,
				reason: trimmed,
			});
		}
	};
	return (
		<Panel>
			<PanelTitle
				hint="Ends the vote now. Every staff member gets an inbox notification with your reason."
				title="Decide as root"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				<RadioGroup
					aria-label="Decision"
					onValueChange={(value) =>
						setOutcome(value === "lifted" ? "lifted" : "upheld")
					}
					value={outcome}
				>
					<Choice id={`${id}-upheld`} title="Keep the ban" value="upheld">
						The case closes and the ban stays.
					</Choice>
					<Choice id={`${id}-lifted`} title="Lift the ban" value="lifted">
						The ban ends now.
					</Choice>
				</RadioGroup>
				{lifting ? (
					<LiftReasonChoice id={id} onChange={setFalseBan} value={falseBan} />
				) : null}
				<Field>
					<FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
					<Textarea
						id={`${id}-reason`}
						maxLength={1000}
						minLength={MIN}
						onChange={(e) => setReason(e.target.value)}
						required
						value={reason}
					/>
					<FieldDescription>
						At least {MIN} characters. Shown to all staff and kept in the audit
						log.
					</FieldDescription>
				</Field>
				<div className="flex justify-end">
					<Button
						disabled={!chosen || trimmed.length < MIN || decide.isPending}
						type="submit"
						variant="outline"
					>
						{decide.isPending ? "Deciding…" : "Decide"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}
