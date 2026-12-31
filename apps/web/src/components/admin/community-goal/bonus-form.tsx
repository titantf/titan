"use client";

// What a community contract unlocks on every server once its goal is met
// (#335): nothing, more XP or more gems a drop, for some hours.
import {
	COMMUNITY_BONUS_LIMITS,
	type CommunityBonus,
	type CommunityBonusKind,
	communityBonusPromise,
} from "@hype/contracts/community-bonus";
import type {
	CommunityGoalPoolRow,
	CommunityPoolBonusInput,
} from "@hype/contracts/community-goals";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { type FormEvent, useId, useState } from "react";

import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";

import { FormButtons, ReasonField, useSave } from "./goal-forms";
import { typedNumber } from "./goal-model";

type Choice = CommunityBonusKind | "none";

const CHOICES: readonly { label: string; value: Choice }[] = [
	{ label: "No bonus", value: "none" },
	{ label: "More XP", value: "xp" },
	{ label: "More gems a drop", value: "drops" },
];

const STRENGTH_LABEL: Record<CommunityBonusKind, string> = {
	drops: "Extra gems a drop",
	xp: "Extra XP in percent",
};
/** What a kind starts with when staff pick it. */
const STRENGTH_START: Record<CommunityBonusKind, string> = {
	drops: "1",
	xp: "100",
};
const HOURS_START = "24";

/** The typed bonus; null for none, undefined while a number is wrong. */
export function typedBonus(
	kind: Choice,
	strengthText: string,
	hoursText: string
): CommunityBonus | null | undefined {
	if (kind === "none") {
		return null;
	}
	const strength = typedNumber(strengthText, {
		...COMMUNITY_BONUS_LIMITS[kind],
		whole: true,
	});
	const hours = typedNumber(hoursText, {
		...COMMUNITY_BONUS_LIMITS.hours,
		whole: true,
	});
	return strength && hours ? { hours, kind, strength } : undefined;
}

export function LimitField({
	label,
	limits,
	onChange,
	value,
}: {
	label: string;
	limits: { max: number; min: number };
	onChange: (value: string) => void;
	value: string;
}) {
	const id = useId();
	const isWrong = !typedNumber(value, { ...limits, whole: true });
	return (
		<Field data-invalid={isWrong || undefined}>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Input
				aria-describedby={`${id}-hint`}
				aria-invalid={isWrong || undefined}
				id={id}
				inputMode="numeric"
				onChange={(e) => onChange(e.target.value)}
				value={value}
			/>
			<FieldDescription id={`${id}-hint`}>
				{limits.min} to {limits.max}.
			</FieldDescription>
		</Field>
	);
}

export function PoolBonusForm({
	onDone,
	row,
}: {
	onDone: () => void;
	row: CommunityGoalPoolRow;
}) {
	const kindId = useId();
	const [seen] = useState({ bonus: row.bonus });
	const [kind, setKind] = useState<Choice>(row.bonus?.kind ?? "none");
	const [strength, setStrength] = useState(String(row.bonus?.strength ?? ""));
	const [hours, setHours] = useState(String(row.bonus?.hours ?? HOURS_START));
	const [reason, setReason] = useState("");
	const save = useSave<CommunityPoolBonusInput>(
		`/pool/${row.id}/bonus`,
		onDone
	);
	const bonus = typedBonus(kind, strength, hours);
	const pick = (next: Choice) => {
		setKind(next);
		if (next !== "none" && next !== kind) {
			setStrength(STRENGTH_START[next]);
		}
	};
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (bonus !== undefined) {
			save.mutate({ bonus, reason: reason.trim(), seen });
		}
	};
	return (
		<form className="mt-4 grid gap-4" onSubmit={submit}>
			<div className="grid gap-4 sm:grid-cols-3">
				<Field>
					<FieldLabel htmlFor={kindId}>Bonus</FieldLabel>
					<OptionSelect
						id={kindId}
						onValueChange={pick}
						options={CHOICES}
						value={kind}
					/>
				</Field>
				{kind === "none" ? null : (
					<>
						<LimitField
							label={STRENGTH_LABEL[kind]}
							limits={COMMUNITY_BONUS_LIMITS[kind]}
							onChange={setStrength}
							value={strength}
						/>
						<LimitField
							label="Hours"
							limits={COMMUNITY_BONUS_LIMITS.hours}
							onChange={setHours}
							value={hours}
						/>
					</>
				)}
			</div>
			<p className="text-muted-foreground text-sm">
				{bonus
					? `${communityBonusPromise(bonus)} It is announced and ends by itself.`
					: "Everyone who helps still gets the chest."}{" "}
				This also counts for the week that runs now, while its goal is not met.
			</p>
			<ReasonField onChange={setReason} value={reason} />
			<FormButtons
				busy={save.isPending}
				disabled={
					bonus === undefined || reason.trim().length < MIN_REASON_LENGTH
				}
				onCancel={onDone}
			/>
		</form>
	);
}
