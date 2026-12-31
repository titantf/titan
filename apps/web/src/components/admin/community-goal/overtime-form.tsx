"use client";

// The stages of Overtime (#1970) for the next community contracts: the share
// of the goal each one needs, and the chests everyone who helps gets.
import type {
	CommunityGoalAdmin,
	CommunityOvertimeInput,
} from "@hype/contracts/community-goals";
import {
	COMMUNITY_OVERTIME_LIMITS,
	type CommunityOvertimeStage,
} from "@hype/contracts/community-overtime";
import {
	chestText,
	SEASON_CHEST_TIERS,
	type SeasonChestTier,
} from "@hype/contracts/season-rewards";
import { Button } from "@hype/ui/components/button";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { OptionSelect } from "@hype/ui/components/option-select";
import { type FormEvent, useId, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";

import { LimitField } from "./bonus-form";
import { FormButtons, ReasonField, useSave } from "./goal-forms";
import { typedNumber } from "./goal-model";

interface TypedStage {
	count: string;
	share: string;
	tier: SeasonChestTier;
}

const TIERS = SEASON_CHEST_TIERS.map((tier) => ({
	label: `${tier.charAt(0).toUpperCase()}${tier.slice(1)}`,
	value: tier,
}));

/** The typed stages; null while a number is wrong or the shares do not go up. */
export function typedStages(
	rows: readonly TypedStage[]
): CommunityOvertimeStage[] | null {
	const stages: CommunityOvertimeStage[] = [];
	for (const { count: countText, share: shareText, tier } of rows) {
		const count = typedNumber(countText, {
			...COMMUNITY_OVERTIME_LIMITS.count,
			whole: true,
		});
		const share = typedNumber(shareText, {
			...COMMUNITY_OVERTIME_LIMITS.share,
			whole: true,
		});
		if (!(count && share) || share <= (stages.at(-1)?.share ?? 0)) {
			return null;
		}
		stages.push({ count, share, tier });
	}
	return stages;
}

function StagesForm({
	onDone,
	stages: saved,
}: {
	onDone: () => void;
	stages: readonly CommunityOvertimeStage[];
}) {
	const formId = useId();
	const [seen] = useState(() => [...saved]);
	const [rows, setRows] = useState<TypedStage[]>(() =>
		saved.map(({ count, share, tier }) => ({
			count: String(count),
			share: String(share),
			tier,
		}))
	);
	const [reason, setReason] = useState("");
	const save = useSave<CommunityOvertimeInput>("/overtime", onDone);
	const stages = typedStages(rows);
	const change = (at: number, patch: Partial<TypedStage>) =>
		setRows((old) =>
			old.map((row, i) => (i === at ? { ...row, ...patch } : row))
		);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (stages) {
			save.mutate({ reason: reason.trim(), seen, stages });
		}
	};
	return (
		<form className="mt-4 grid gap-4" onSubmit={submit}>
			{rows.map((row, i) => {
				const tierId = `${formId}-tier-${i}`;
				return (
					<fieldset
						className="grid gap-4 sm:grid-cols-3"
						// biome-ignore lint/suspicious/noArrayIndexKey: a stage is its place in the list
						key={i}
					>
						<legend className="mb-2 font-semibold text-sm">
							Stage {i + 1}
						</legend>
						<LimitField
							label="Percent of the goal"
							limits={COMMUNITY_OVERTIME_LIMITS.share}
							onChange={(share) => change(i, { share })}
							value={row.share}
						/>
						<LimitField
							label="Chests"
							limits={COMMUNITY_OVERTIME_LIMITS.count}
							onChange={(count) => change(i, { count })}
							value={row.count}
						/>
						<Field>
							<FieldLabel htmlFor={tierId}>Kind of chest</FieldLabel>
							<OptionSelect
								id={tierId}
								onValueChange={(tier) => change(i, { tier })}
								options={TIERS}
								value={row.tier}
							/>
						</Field>
					</fieldset>
				);
			})}
			<p className="text-muted-foreground text-sm">
				{stages
					? "This counts from the next week on. The week that runs now keeps its stages."
					: "Each stage needs a higher percent than the one before it."}
			</p>
			<ReasonField onChange={setReason} value={reason} />
			<FormButtons
				busy={save.isPending}
				disabled={!stages || reason.trim().length < MIN_REASON_LENGTH}
				onCancel={onDone}
			/>
		</form>
	);
}

/** The stages of the next weeks, with a form to change them. */
export function OvertimeStaff({
	overtime,
}: {
	overtime: NonNullable<CommunityGoalAdmin["overtime"]>;
}) {
	const [isOpen, setOpen] = useState(false);
	const same =
		!overtime.current ||
		JSON.stringify(overtime.current) === JSON.stringify(overtime.next);
	return (
		<Panel>
			<PanelTitle
				actions={
					isOpen ? null : (
						<Button onClick={() => setOpen(true)} size="sm" variant="secondary">
							Change stages
						</Button>
					)
				}
				hint={`When a goal is met before its week ends, every point after it counts for these stages. Everyone who helps in Overtime gets the chests.${same ? "" : " The week that runs now has other stages."}`}
				title="Overtime, from the next week on"
			/>
			{isOpen ? (
				<StagesForm onDone={() => setOpen(false)} stages={overtime.next} />
			) : (
				<ul className="mt-4 grid gap-1 text-sm tabular-nums">
					{overtime.next.map((stage) => (
						<li key={stage.share}>
							+{stage.share}% of the goal: {chestText(stage)}
						</li>
					))}
				</ul>
			)}
		</Panel>
	);
}
