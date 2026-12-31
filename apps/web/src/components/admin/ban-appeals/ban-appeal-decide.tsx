"use client";

// Deciding a ban appeal (/admin/ban-appeals, #1629), in its list and on its
// own page: accept, shorten or deny, each with a reason. The ban changes in
// the same step, or a staff vote starts when somebody else gave the ban.
import type {
	AdminBanAppealDetail,
	BanAppealDecideResponse,
	BanAppealOutcome,
} from "@hype/contracts/admin-ban-appeals";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { CheckIcon, ClockIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";

import { useLiftReason } from "@/components/admin/ban-reviews/review-forms";
import {
	type AnswerChoice,
	ChoiceForm,
	type ChoiceText,
	useReasonDraft,
} from "@/components/admin/kit/answer-form";
import { StaffTime } from "@/components/admin/kit/staff-time";
import {
	BAN_LENGTHS,
	BAN_UNITS,
	type BanLength,
	type BanUnit,
	banMinutes,
	customLengthProblem,
} from "@/components/admin/people/ban-length";
import { SimpleSelect } from "@/components/admin/simple-select";
import { toast } from "@/lib/toast";

import { useDecideBanAppeal } from "./use-ban-appeals";

/** Every length but permanent: a shortened ban always ends. */
const LENGTHS = BAN_LENGTHS.filter((l) => l.value !== "0");
const WEEK: BanLength = String(7 * 24 * 60);

const DONE: Record<BanAppealOutcome, string> = {
	accepted: "Appeal accepted.",
	denied: "Appeal denied. The ban stays.",
	shortened: "Ban shortened.",
};

const doneText = (out: BanAppealDecideResponse, outcome: BanAppealOutcome) =>
	out.pending
		? "Staff vote started. The vote decides this appeal."
		: DONE[outcome];

const TEXT: ChoiceText = {
	busy: "Deciding…",
	hint: "For the staff log. The player does not see it.",
	label: "Decision",
	submit: "Decide",
};

interface Length {
	amount: string;
	length: BanLength;
	unit: BanUnit;
}

const lengthProblem = ({ amount, length, unit }: Length) =>
	length === "custom" ? customLengthProblem(amount, unit) : null;

/** When the shortened ban ends, counted from now. */
function EndsField({
	ends,
	onChange,
	value,
}: {
	/** When it ends as it is; null when it never does. */
	ends: string | null;
	onChange: (value: Length) => void;
	value: Length;
}) {
	const id = useId();
	// Nothing is wrong yet before a number is typed.
	const problem = value.amount ? lengthProblem(value) : null;
	const set = (patch: Partial<Length>) => onChange({ ...value, ...patch });
	return (
		<Field>
			<FieldLabel htmlFor={`${id}-length`}>Ban ends in</FieldLabel>
			<SimpleSelect
				id={`${id}-length`}
				onChange={(length) => set({ length })}
				options={LENGTHS}
				value={value.length}
			/>
			{value.length === "custom" ? (
				<div className="grid grid-cols-[1fr_auto] gap-2">
					<Input
						aria-describedby={problem ? `${id}-problem` : undefined}
						aria-invalid={problem ? true : undefined}
						aria-label="Custom length"
						className="tabular-nums"
						inputMode="numeric"
						min={1}
						onChange={(e) => set({ amount: e.target.value })}
						type="number"
						value={value.amount}
					/>
					<SimpleSelect
						aria-label="Unit"
						id={`${id}-unit`}
						onChange={(unit) => set({ unit })}
						options={BAN_UNITS}
						value={value.unit}
					/>
				</div>
			) : null}
			{problem ? (
				<FieldError id={`${id}-problem`}>{problem}</FieldError>
			) : (
				<FieldDescription>
					Counted from now.
					{ends ? (
						<>
							{" "}
							Without this it ends{" "}
							<StaffTime date={ends} line relative={false} />.
						</>
					) : null}
				</FieldDescription>
			)}
		</Field>
	);
}

/**
 * Accept, shorten and deny on an open appeal, and why one is not offered. Give
 * it the running vote's id as its key, so a new vote starts it over.
 */
export function DecisionForm({
	appeal,
	root,
}: {
	appeal: AdminBanAppealDetail;
	/** Root decides over a running staff vote. */
	root: boolean;
}) {
	const { accept, deny, shorten } = appeal.can;
	const [length, setLength] = useState<Length>({
		amount: "",
		length: WEEK,
		unit: "days",
	});
	const { ask, falseBan } = useLiftReason();
	// Root ends a running vote with a lift: a false ban gives a strike (#221).
	const asksWhy = root && appeal.vote?.open === true;
	const why = useReasonDraft(`ban-appeal:${appeal.number}`);
	const decide = useDecideBanAppeal(appeal.number, (out, outcome) => {
		why.clear();
		toast.success(doneText(out, outcome));
	});
	const choices: AnswerChoice<BanAppealOutcome>[] = [
		{
			...(asksWhy ? ask : {}),
			button: "Accept",
			disabled: !accept.ok,
			icon: CheckIcon,
			says: accept.text ?? "The ban is lifted and the player is told.",
			tone: "main",
			value: "accepted",
		},
		{
			button: "Shorten",
			disabled: !shorten.ok,
			icon: ClockIcon,
			questions: (
				<EndsField
					ends={appeal.currentBan?.expiresAt ?? null}
					onChange={setLength}
					value={length}
				/>
			),
			ready: lengthProblem(length) === null,
			says:
				shorten.text ?? "The ban gets an earlier end and the player is told.",
			value: "shortened",
		},
		{
			button: "Deny",
			disabled: !deny.ok,
			icon: XIcon,
			says: deny.text ?? "The ban stays as it is and the player is told.",
			tone: "danger",
			value: "denied",
		},
	];
	const send = (outcome: BanAppealOutcome, reason: string) =>
		decide.mutate({
			outcome,
			reason,
			...(outcome === "accepted" && asksWhy
				? { falseBan: falseBan === true }
				: {}),
			...(outcome === "shortened"
				? {
						endsInMinutes:
							banMinutes(length.length, length.amount, length.unit) ??
							undefined,
					}
				: {}),
		});
	const blocked = [
		...new Set(
			[accept, shorten, deny].flatMap((p) => (!p.ok && p.text ? [p.text] : []))
		),
	];
	return (
		<div className="grid min-w-0 gap-3">
			{choices.some((choice) => !choice.disabled) ? (
				<ChoiceForm<BanAppealOutcome>
					choices={choices}
					onAnswer={send}
					pending={decide.isPending}
					reason={why}
					text={TEXT}
				/>
			) : null}
			{blocked.map((text) => (
				<p className="rounded-lg bg-tint px-3 py-2 text-sm" key={text}>
					{text}
				</p>
			))}
		</div>
	);
}
