"use client";

import {
	BAN_LIFT_REASON_TEXT,
	type BanReviewDecideInput,
	type BanReviewDetail,
	type BanReviewVoteInput,
} from "@hype/contracts/ban-reviews";
import { RadioGroup } from "@hype/ui/components/radio-group";
import { LockIcon, LockOpenIcon } from "lucide-react";
import { useId, useState } from "react";

import {
	ChoiceForm,
	type ChoiceText,
	useReasonDraft,
} from "@/components/admin/kit/answer-form";
import { VoteChoice } from "@/components/admin/kit/staff-vote";

import { useReviewAnswer } from "./use-ban-reviews";

/**
 * With a lift: was the ban false, or is it lifted for another reason (#221)?
 * Nothing is picked beforehand, because a false ban gives the staff member who
 * issued it a strike.
 */
function LiftReasonChoice({
	onChange,
	value,
}: {
	onChange: (falseBan: boolean) => void;
	value: boolean | undefined;
}) {
	const id = useId();
	const picked = value ? "false" : "other";
	return (
		<div className="grid gap-2">
			<p className="font-medium text-sm" id={`${id}-label`}>
				Why is the ban lifted?
			</p>
			<RadioGroup
				aria-labelledby={`${id}-label`}
				onValueChange={(next) => onChange(next === "false")}
				value={value === undefined ? null : picked}
			>
				<VoteChoice
					id={`${id}-false-ban`}
					title={BAN_LIFT_REASON_TEXT["false-ban"]}
					value="false"
				>
					The player did not deserve this ban. If the case ends this way,
					whoever issued it gets a strike.
				</VoteChoice>
				<VoteChoice
					id={`${id}-other`}
					title={BAN_LIFT_REASON_TEXT.other}
					value="other"
				>
					The ban was fair to give, for example a second chance or long enough
					served. Nobody gets a strike.
				</VoteChoice>
			</RadioGroup>
		</div>
	);
}

/** The strike question of an answer that lifts a ban, and what was answered. */
export function useLiftReason() {
	const [falseBan, setFalseBan] = useState<boolean>();
	return {
		/** For the answer that lifts it. */
		ask: {
			questions: <LiftReasonChoice onChange={setFalseBan} value={falseBan} />,
			ready: falseBan !== undefined,
		},
		falseBan,
	};
}

const VOTE_TEXT: ChoiceText = {
	busy: "Voting…",
	hint: "Your vote and reason are shown to every staff member. You cannot change it later.",
	label: "Your vote",
	submit: "Send vote",
};

/** Keep or lift, with the reason every staff member will read. */
export function VoteForm({ review }: { review: BanReviewDetail }) {
	const { ask, falseBan } = useLiftReason();
	const why = useReasonDraft(`ban-review:${review.id}:vote`);
	const vote = useReviewAnswer<BanReviewVoteInput>(review, "vote", (next) => {
		why.clear();
		return next.status === "closed"
			? "Vote counted. Your vote decided the case."
			: "Vote counted.";
	});
	return (
		<ChoiceForm<BanReviewVoteInput["choice"]>
			choices={[
				{
					button: "Keep the ban",
					icon: LockIcon,
					says: "The ban was fair and stays as it is.",
					value: "uphold",
				},
				{
					...ask,
					button: "Lift the ban",
					icon: LockOpenIcon,
					says: "The ban ends for the player as soon as the vote is decided.",
					value: "lift",
				},
			]}
			onAnswer={(choice, reason) =>
				vote.mutate({
					choice,
					falseBan: choice === "lift" ? falseBan : undefined,
					reason,
				})
			}
			pending={vote.isPending}
			reason={why}
			text={VOTE_TEXT}
		/>
	);
}

const DECIDE_TEXT: ChoiceText = {
	busy: "Deciding…",
	hint: "Ends the vote now. Every staff member gets an inbox notification with your reason, and it is kept in the audit log.",
	label: "Decide as root",
	submit: "Decide",
};

/**
 * Root decides without waiting for the vote. Every staff member is told, so
 * an override is never quiet.
 */
export function DecideForm({ review }: { review: BanReviewDetail }) {
	const { ask, falseBan } = useLiftReason();
	const why = useReasonDraft(`ban-review:${review.id}:decide`);
	const decide = useReviewAnswer<BanReviewDecideInput>(
		review,
		"decide",
		(next) => {
			why.clear();
			return next.outcome === "lifted"
				? "Ban lifted. Staff were told."
				: "Ban kept. Staff were told.";
		}
	);
	return (
		<ChoiceForm<BanReviewDecideInput["outcome"]>
			choices={[
				{
					button: "Keep the ban",
					icon: LockIcon,
					says: "The case closes and the ban stays.",
					value: "upheld",
				},
				{
					...ask,
					button: "Lift the ban",
					icon: LockOpenIcon,
					says: "The ban ends now.",
					value: "lifted",
				},
			]}
			onAnswer={(outcome, reason) =>
				decide.mutate({
					falseBan: outcome === "lifted" ? falseBan : undefined,
					outcome,
					reason,
				})
			}
			pending={decide.isPending}
			reason={why}
			text={DECIDE_TEXT}
		/>
	);
}
