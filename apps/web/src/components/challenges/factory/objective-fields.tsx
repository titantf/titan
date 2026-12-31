"use client";

// What a campaign contract asks for: one module with its rules and goal, or
// several objectives with a rule for when it is done (#248).
import {
	type ChallengeCompletion,
	MAX_CHALLENGE_OBJECTIVES,
} from "@hype/contracts/challenges";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";

import type { FactoryOptions } from "../types";
import { Field } from "./shared";

export interface ObjectiveRow {
	key: string;
	lawModuleId: string;
	map: string;
	name: string;
	parameters: string;
	points: string;
}

export interface Goal {
	completion: ChallengeCompletion;
	/** One row: the contract's own module. */
	rows: ObjectiveRow[];
}

const objective = (key: string, lawModuleId: string): ObjectiveRow => ({
	key,
	lawModuleId,
	map: "",
	name: "",
	parameters: "",
	points: "10",
});

/** One module to start with, under the same key on the server and the page. */
export const newGoal = (lawModuleId: string): Goal => ({
	completion: "all",
	rows: [objective("objective-0", lawModuleId)],
});

let rowSeq = 0;
const nextKey = () => {
	rowSeq += 1;
	return `objective-${rowSeq}`;
};

const moduleBody = ({
	lawModuleId,
	map,
	parameters,
	points,
}: ObjectiveRow) => ({
	lawModuleId,
	map,
	parameters,
	points: Number(points) || 0,
});

/** The goal as the API takes it. */
export function goalBody({ completion, rows }: Goal) {
	const [first] = rows;
	return first && rows.length === 1
		? moduleBody(first)
		: {
				completion,
				objectives: rows.map((r) => ({ ...moduleBody(r), name: r.name })),
			};
}

const COMPLETIONS: { label: string; value: ChallengeCompletion }[] = [
	{ label: "All objectives", value: "all" },
	{ label: "Any one objective", value: "any" },
];

/** What each module counts, in words; its code only tells two alike apart. */
const moduleOptions = (modules: FactoryOptions["modules"]) =>
	modules.map(({ code, description, id }) => {
		const alone =
			modules.filter((m) => m.description === description).length === 1;
		const words = alone ? description : `${description} (${code})`;
		return { label: description ? words : code, title: code, value: id };
	});

function ModuleFields({
	modules,
	onChange,
	row,
}: {
	modules: FactoryOptions["modules"];
	onChange: (patch: Partial<ObjectiveRow>) => void;
	row: ObjectiveRow;
}) {
	return (
		<>
			<Field
				hint="Which module detects progress."
				htmlFor={`${row.key}-module`}
				label="Contract module"
			>
				<OptionSelect
					id={`${row.key}-module`}
					onValueChange={(next) => onChange({ lawModuleId: next })}
					options={moduleOptions(modules)}
					value={row.lawModuleId}
				/>
			</Field>
			<div className="grid gap-3 sm:grid-cols-3">
				<Field
					hint="Times the action must be done."
					htmlFor={`${row.key}-points`}
					label="Points"
				>
					<Input
						id={`${row.key}-points`}
						min={1}
						onChange={(e) => onChange({ points: e.target.value })}
						required
						type="number"
						value={row.points}
					/>
				</Field>
				<Field htmlFor={`${row.key}-params`} label="Module parameters">
					<Input
						id={`${row.key}-params`}
						onChange={(e) => onChange({ parameters: e.target.value })}
						placeholder="scout,soldier,red!SELF,alive"
						value={row.parameters}
					/>
				</Field>
				<Field htmlFor={`${row.key}-map`} label="Module map">
					<Input
						id={`${row.key}-map`}
						onChange={(e) => onChange({ map: e.target.value })}
						placeholder="mvm_decoy"
						value={row.map}
					/>
				</Field>
			</div>
		</>
	);
}

export function ObjectiveFields({
	goal,
	modules,
	onChange,
}: {
	goal: Goal;
	modules: FactoryOptions["modules"];
	onChange: (goal: Goal) => void;
}) {
	const { completion, rows } = goal;
	const several = rows.length > 1;
	const completionId = `${rows[0]?.key}-completion`;
	const update = (key: string, patch: Partial<ObjectiveRow>) =>
		onChange({
			completion,
			rows: rows.map((r) => (r.key === key ? { ...r, ...patch } : r)),
		});
	return (
		<div className="space-y-4">
			{several ? (
				<Field
					hint="The rewards are paid once, when the contract is done."
					htmlFor={completionId}
					label="Done with"
				>
					<OptionSelect
						id={completionId}
						onValueChange={(next) =>
							onChange({ completion: next === "any" ? "any" : "all", rows })
						}
						options={COMPLETIONS}
						value={completion}
					/>
				</Field>
			) : null}
			{rows.map((row, i) =>
				several ? (
					<fieldset className="space-y-3 rounded-md bg-tint p-3" key={row.key}>
						<legend className="px-1 text-muted-foreground text-xs">
							Objective {i + 1}
						</legend>
						<Field htmlFor={`${row.key}-name`} label="What to do">
							<Input
								id={`${row.key}-name`}
								maxLength={120}
								onChange={(e) => update(row.key, { name: e.target.value })}
								placeholder="Finish 10 waves"
								required
								value={row.name}
							/>
						</Field>
						<ModuleFields
							modules={modules}
							onChange={(patch) => update(row.key, patch)}
							row={row}
						/>
						<Button
							onClick={() =>
								onChange({
									completion,
									rows: rows.filter((r) => r.key !== row.key),
								})
							}
							size="sm"
							type="button"
							variant="outline"
						>
							Remove objective
						</Button>
					</fieldset>
				) : (
					<ModuleFields
						key={row.key}
						modules={modules}
						onChange={(patch) => update(row.key, patch)}
						row={row}
					/>
				)
			)}
			{rows.length < MAX_CHALLENGE_OBJECTIVES ? (
				<Button
					onClick={() =>
						onChange({
							completion,
							rows: [...rows, objective(nextKey(), modules[0]?.id ?? "")],
						})
					}
					size="sm"
					type="button"
					variant="outline"
				>
					Add objective
				</Button>
			) : null}
		</div>
	);
}
