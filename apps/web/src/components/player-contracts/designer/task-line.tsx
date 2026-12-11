"use client";

// One task as a sentence: "Get [50] [kills] as [Soldier] on [any team] in
// [any map] ([any gamemode])". Each bracketed word is a picker; the goal's
// limits show right under it, never as an error after sending.
import type {
	PlayerContractClass,
	PlayerContractLawCode,
	PlayerContractTeam,
} from "@hype/contracts/player-contract-rules";
import {
	PLAYER_CONTRACT_CLASSES,
	PLAYER_CONTRACT_LAW,
} from "@hype/contracts/player-contract-rules";
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { TaskDraft } from "./draft";
import { goalLimits, goalProblem } from "./draft";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const PICKER =
	"h-8 rounded-md bg-primary/10 px-2 font-semibold text-primary text-sm outline-none transition-colors hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring";

function Picker({
	label,
	onChange,
	options,
	value,
}: {
	label: string;
	onChange: (value: string) => void;
	options: { label: string; value: string }[];
	value: string;
}) {
	return (
		<select
			aria-label={label}
			className={cn(PICKER, "max-w-48 appearance-none")}
			onChange={(e) => onChange(e.target.value)}
			value={value}
		>
			{options.map((o) => (
				<option key={o.value} value={o.value}>
					{o.label}
				</option>
			))}
		</select>
	);
}

const Word = ({ children }: { children: ReactNode }) => (
	<span className="text-muted-foreground">{children}</span>
);

export function TaskLine({
	index,
	modules,
	onChange,
	onRemove,
	options,
	runLimitHours,
	task,
}: {
	index: number;
	modules: PlayerContractOptions["modules"];
	onChange: (task: TaskDraft) => void;
	onRemove: (() => void) | null;
	options: Pick<PlayerContractOptions, "gamemodes" | "maps">;
	runLimitHours: number;
	task: TaskDraft;
}) {
	const limits = goalLimits(task, runLimitHours);
	const problem = goalProblem(task, runLimitHours);
	const set = (patch: Partial<TaskDraft>) => onChange({ ...task, ...patch });
	return (
		<div className="rounded-lg bg-muted/50 p-3">
			<div className="flex items-start gap-2">
				<span className="pt-1.5 font-semibold text-muted-foreground text-sm">
					{index + 1}.
				</span>
				<div className="flex flex-1 flex-wrap items-center gap-x-1.5 gap-y-2 text-sm leading-8">
					<Word>Get</Word>
					<span className="inline-flex flex-col">
						<input
							aria-describedby={`goal-hint-${index}`}
							aria-invalid={problem !== null}
							aria-label={`Task ${index + 1} goal`}
							className={cn(
								PICKER,
								"w-24 text-right",
								problem && "bg-warning/15 text-warning"
							)}
							inputMode="numeric"
							onChange={(e) =>
								set({ goal: e.target.value.replace(/\D/gu, "") })
							}
							value={task.goal}
						/>
					</span>
					<Picker
						label={`Task ${index + 1} objective`}
						onChange={(code) => {
							const next = code as PlayerContractLawCode;
							const prev = PLAYER_CONTRACT_LAW[task.code].class;
							const now = PLAYER_CONTRACT_LAW[next].class;
							set(
								prev === now
									? { code: next }
									: {
											code: next,
											goal: String(
												goalLimits({ ...task, code: next }, runLimitHours).min
											),
										}
							);
						}}
						options={modules.map((m) => ({
							label: m.label.toLowerCase(),
							value: m.code,
						}))}
						value={task.code}
					/>
					<Word>as</Word>
					<Picker
						label={`Task ${index + 1} class`}
						onChange={(v) => set({ class: v as PlayerContractClass | "" })}
						options={[
							{ label: "any class", value: "" },
							...PLAYER_CONTRACT_CLASSES.map((c) => ({
								label: cap(c),
								value: c,
							})),
						]}
						value={task.class}
					/>
					<Word>on</Word>
					<Picker
						label={`Task ${index + 1} team`}
						onChange={(v) => set({ team: v as PlayerContractTeam | "" })}
						options={[
							{ label: "any team", value: "" },
							{ label: "RED", value: "red" },
							{ label: "BLU", value: "blue" },
						]}
						value={task.team}
					/>
					<Word>in</Word>
					<Picker
						label={`Task ${index + 1} map`}
						onChange={(v) => set({ map: v })}
						options={[
							{ label: "any map", value: "" },
							...options.maps.map((m) => ({ label: m, value: m })),
						]}
						value={task.map}
					/>
					{options.gamemodes.length > 0 ? (
						<>
							<Word>playing</Word>
							<Picker
								label={`Task ${index + 1} gamemode`}
								onChange={(v) => set({ gamemode: v })}
								options={[
									{ label: "any gamemode", value: "" },
									...options.gamemodes.map((g) => ({ label: g, value: g })),
								]}
								value={task.gamemode}
							/>
						</>
					) : null}
				</div>
				{onRemove ? (
					<Button
						aria-label={`Remove task ${index + 1}`}
						onClick={onRemove}
						size="icon-sm"
						variant="ghost"
					>
						<XIcon />
					</Button>
				) : null}
			</div>
			<p
				className={cn(
					"mt-1 pl-6 text-xs",
					problem ? "text-warning" : "text-muted-foreground"
				)}
				id={`goal-hint-${index}`}
			>
				{problem ? `${problem}. ` : ""}Goal: {limits.hint}.
			</p>
		</div>
	);
}
