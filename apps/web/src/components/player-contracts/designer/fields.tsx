"use client";

// The builder side of the Contract Designer: name and description, the tasks
// as sentences with wildcard pickers, then money and timing as one more
// sentence.
import {
	PLAYER_CONTRACT_LIMITS as L,
	type PlayerContractLawCode,
} from "@hype/contracts/player-contract-rules";
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { PlainInput } from "@hype/ui/components/plain-input";
import { Textarea } from "@hype/ui/components/textarea";
import { PlusIcon } from "lucide-react";

import { dollars, runLimitLabel } from "../format";
import { type Draft, newTask } from "./draft";
import { RewardPicker } from "./reward-picker";
import { TaskLine } from "./task-line";

const RUN_LIMITS = [1, 2, 3, 4, 6, 8, 12, 24, 48, 72];
const DURATIONS = Array.from(
	{ length: L.durationMaxDays - L.durationMinDays + 1 },
	(_, i) => L.durationMinDays + i
);

const PICKER =
	"h-8 rounded-md bg-primary/10 px-2 font-semibold text-primary text-sm outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring";

function Block({
	children,
	title,
}: {
	children: React.ReactNode;
	title: string;
}) {
	return (
		<section className="space-y-3 rounded-xl bg-card p-4">
			<h2 className="font-semibold text-sm">{title}</h2>
			{children}
		</section>
	);
}

export function DesignerFields({
	draft,
	onChange,
	options,
}: {
	draft: Draft;
	onChange: (draft: Draft) => void;
	options: PlayerContractOptions;
}) {
	const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
	const firstFree =
		options.modules.find((m) => !draft.tasks.some((t) => t.code === m.code))
			?.code ?? options.modules[0]?.code;
	const hasModules = options.modules.length > 0;
	// The code of the next task to add, or null at the task limit.
	const addCode =
		draft.tasks.length < L.tasksMax && firstFree ? firstFree : null;
	return (
		<div className="space-y-4">
			<Block title="The contract">
				<div className="space-y-1">
					<Label htmlFor="job-name">Name</Label>
					<Input
						id="job-name"
						maxLength={L.nameMax}
						onChange={(e) => set({ name: e.target.value })}
						placeholder="Rocket Practice"
						value={draft.name}
					/>
					<p className="text-muted-foreground text-xs">
						{L.nameMin} to {L.nameMax} characters. Links and markup are removed.
					</p>
				</div>
				<div className="space-y-1">
					<Label htmlFor="job-description">Description</Label>
					<Textarea
						id="job-description"
						maxLength={L.descriptionMax}
						onChange={(e) => set({ description: e.target.value })}
						placeholder="What should players do, and why?"
						rows={3}
						value={draft.description}
					/>
					<p className="text-muted-foreground text-xs">
						{draft.description.length}/{L.descriptionMax}
					</p>
				</div>
			</Block>
			<Block title="Tasks">
				{draft.tasks.map((task, i) => (
					<TaskLine
						index={i}
						// biome-ignore lint/suspicious/noArrayIndexKey: tasks are ordered and have no id
						key={i}
						modules={options.modules}
						onChange={(next) =>
							set({ tasks: draft.tasks.map((t, j) => (j === i ? next : t)) })
						}
						onRemove={
							draft.tasks.length > L.tasksMin
								? () => set({ tasks: draft.tasks.filter((_, j) => j !== i) })
								: null
						}
						options={options}
						runLimitHours={draft.runLimitHours}
						task={task}
					/>
				))}
				{options.modules.length === 0 ? (
					<p className="rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
						No objectives are open for workshop contracts right now, so a
						contract cannot be posted. Try again later.
					</p>
				) : null}
				{hasModules && addCode ? (
					<Button
						onClick={() =>
							set({
								tasks: [
									...draft.tasks,
									newTask(addCode as PlayerContractLawCode),
								],
							})
						}
						size="sm"
						variant="secondary"
					>
						<PlusIcon />
						Add a task ({draft.tasks.length} of {L.tasksMax})
					</Button>
				) : null}
				{hasModules && !addCode ? (
					<p className="text-muted-foreground text-xs">
						{L.tasksMax} tasks is the most a contract can have.
					</p>
				) : null}
			</Block>
			<Block title="Reward and time">
				<div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-sm leading-8">
					<span className="text-muted-foreground">Pay $</span>
					<PlainInput
						aria-label="Reward per completion in dollars"
						className={`${PICKER} w-20 text-right`}
						inputMode="numeric"
						onChange={(e) => set({ reward: e.target.value.replace(/\D/g, "") })}
						value={draft.reward}
					/>
					<span className="text-muted-foreground">to each of</span>
					<PlainInput
						aria-label="Completions"
						className={`${PICKER} w-14 text-right`}
						inputMode="numeric"
						onChange={(e) => set({ slots: e.target.value.replace(/\D/g, "") })}
						value={draft.slots}
					/>
					<span className="text-muted-foreground">players. Keep it up for</span>
					<OptionSelect
						aria-label="Days on the board"
						className={PICKER}
						onValueChange={(next) => set({ durationDays: Number(next) })}
						options={DURATIONS.map((d) => ({
							label: `${d} day${d === 1 ? "" : "s"}`,
							value: String(d),
						}))}
						value={String(draft.durationDays)}
					/>
					<span className="text-muted-foreground">with</span>
					<OptionSelect
						aria-label="Time limit per run"
						className={PICKER}
						onValueChange={(next) => set({ runLimitHours: Number(next) })}
						options={RUN_LIMITS.map((h) => ({
							label: runLimitLabel(h),
							value: String(h),
						}))}
						value={String(draft.runLimitHours)}
					/>
					<span className="text-muted-foreground">per run.</span>
				</div>
				<RewardPicker
					onChange={(items) => set({ items })}
					slots={Number(draft.slots) || 0}
					value={draft.items}
				/>
				<p className="text-muted-foreground text-xs">
					{dollars(L.rewardMinCents)} to {dollars(L.rewardMaxCents)} per
					completion (0 when you give items), {L.slotsMin} to {L.slotsMax}{" "}
					completions, at most {dollars(L.poolMaxCents)} per contract. A run
					finished after its time limit is not paid.
				</p>
			</Block>
		</div>
	);
}
