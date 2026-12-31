"use client";

import type {
	CommunityGoalAdmin,
	CommunityGoalPoolRow,
	CommunityPoolGoalInput,
	CommunityWeekGoalInput,
} from "@hype/contracts/community-goals";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";

import { toastError } from "@/components/commerce/use-api-error";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { GOAL_RANGE, SHARE_RANGE, typedNumber } from "./goal-model";

export const GOAL_PATH = "/api/challenges/community/admin";
export const GOAL_KEY = ["admin", "community-goal"] as const;

const codeOf = (error: unknown) =>
	error instanceof ApiError ? error.code : null;

/** Refusals that say the form shows something that is no longer so. */
const OUTDATED: ReadonlySet<string | null> = new Set([
	"ALREADY_COMPLETED",
	"EDIT_CONFLICT",
	"NOT_FOUND",
]);

/** Save a form; `onDone` closes it: saved, or out of date (#6088). */
export function useSave<T extends object>(path: string, onDone: () => void) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	return useMutation({
		mutationFn: (body: T) =>
			api.put<CommunityGoalAdmin>(`${GOAL_PATH}${path}`, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: async (error) => {
			attempt.settle(error);
			toastError(error);
			if (OUTDATED.has(codeOf(error))) {
				// The form opens again with what is stored now.
				await queryClient.invalidateQueries({ queryKey: GOAL_KEY });
				onDone();
			}
		},
		onSuccess: (res) => {
			attempt.reset();
			queryClient.setQueryData(GOAL_KEY, res);
			toast.success("Saved.");
			onDone();
		},
	});
}

const textOf = (value: number | null) => (value === null ? "" : String(value));

function NumberField({
	hint,
	label,
	onChange,
	value,
	wrong,
}: {
	hint: string;
	label: string;
	onChange: (value: string) => void;
	value: string;
	wrong: boolean;
}) {
	const id = useId();
	return (
		<Field data-invalid={wrong || undefined}>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Input
				aria-describedby={`${id}-hint`}
				aria-invalid={wrong || undefined}
				id={id}
				inputMode="decimal"
				onChange={(e) => onChange(e.target.value)}
				placeholder="Automatic"
				value={value}
			/>
			<FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
		</Field>
	);
}

export function ReasonField({
	onChange,
	value,
}: {
	onChange: (value: string) => void;
	value: string;
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>Reason</FieldLabel>
			<Input
				id={id}
				maxLength={500}
				minLength={MIN_REASON_LENGTH}
				onChange={(e) => onChange(e.target.value)}
				required
				value={value}
			/>
			<FieldDescription>
				Stored in the staff audit log, which every admin can read.
			</FieldDescription>
		</Field>
	);
}

/** This week's goal: a number, or empty for the automatic one. */
export function WeekGoalForm({
	onDone,
	week,
}: {
	onDone: () => void;
	week: NonNullable<CommunityGoalAdmin["current"]>;
}) {
	// As it was opened: a later load can show another week.
	const [seen] = useState({ goal: week.goal, week: week.week });
	const [text, setText] = useState(
		textOf(week.source === "staff" ? week.goal : null)
	);
	/** The typed goal that the server says is met at once (#6086). */
	const [warned, setWarned] = useState<string | null>(null);
	const [reason, setReason] = useState("");
	const save = useSave<CommunityWeekGoalInput>("/week", onDone);
	const value = typedNumber(text, GOAL_RANGE);
	const isMet =
		warned === text || (typeof value === "number" && value <= week.progress);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (value !== undefined) {
			save.mutate(
				{ goal: value, meetsNow: isMet, reason: reason.trim(), seen },
				{
					onError: (error) => {
						if (codeOf(error) === "GOAL_MET_NOW") {
							setWarned(text);
						}
					},
				}
			);
		}
	};
	return (
		<form className="mt-4 grid gap-4" onSubmit={submit}>
			<NumberField
				hint={
					isMet
						? "Players already have this many: the goal is met at once and everyone who helped gets the chest."
						: "For this week only. Leave it empty for the automatic goal."
				}
				label="Goal this week"
				onChange={setText}
				value={text}
				wrong={value === undefined}
			/>
			<ReasonField onChange={setReason} value={reason} />
			<FormButtons
				busy={save.isPending}
				disabled={
					value === undefined || reason.trim().length < MIN_REASON_LENGTH
				}
				onCancel={onDone}
			/>
		</form>
	);
}

/** A contract's fixed goal and share, from its next week on. */
export function PoolGoalForm({
	onDone,
	row,
}: {
	onDone: () => void;
	row: CommunityGoalPoolRow;
}) {
	const [seen] = useState({
		fixedGoal: row.fixedGoal,
		sharePercent: row.sharePercent,
	});
	const [goalText, setGoalText] = useState(textOf(row.fixedGoal));
	const [shareText, setShareText] = useState(textOf(row.sharePercent));
	const [reason, setReason] = useState("");
	const save = useSave<CommunityPoolGoalInput>(`/pool/${row.id}`, onDone);
	const fixedGoal = typedNumber(goalText, GOAL_RANGE);
	const sharePercent = typedNumber(shareText, SHARE_RANGE);
	const isReady =
		fixedGoal !== undefined &&
		sharePercent !== undefined &&
		reason.trim().length >= MIN_REASON_LENGTH;
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (fixedGoal !== undefined && sharePercent !== undefined) {
			save.mutate({ fixedGoal, reason: reason.trim(), seen, sharePercent });
		}
	};
	return (
		<form className="mt-4 grid gap-4" onSubmit={submit}>
			<div className="grid gap-4 sm:grid-cols-2">
				<NumberField
					hint="Players who help, in percent. Empty: measured in the last weeks."
					label="Share of players"
					onChange={setShareText}
					value={shareText}
					wrong={sharePercent === undefined}
				/>
				<NumberField
					hint="The same goal every time, whoever plays. Empty: automatic."
					label="Fixed goal"
					onChange={setGoalText}
					value={goalText}
					wrong={fixedGoal === undefined}
				/>
			</div>
			<ReasonField onChange={setReason} value={reason} />
			<FormButtons
				busy={save.isPending}
				disabled={!isReady}
				onCancel={onDone}
			/>
		</form>
	);
}

export function FormButtons({
	busy,
	disabled,
	onCancel,
}: {
	busy: boolean;
	disabled: boolean;
	onCancel: () => void;
}) {
	return (
		<div className="flex justify-end gap-2">
			<Button
				disabled={busy}
				onClick={onCancel}
				type="button"
				variant="secondary"
			>
				Cancel
			</Button>
			<Button busy={busy} disabled={disabled} type="submit">
				{busy ? "Saving…" : "Save"}
			</Button>
		</div>
	);
}
