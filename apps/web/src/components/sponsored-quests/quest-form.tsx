"use client";

import { dailyGoalRange } from "@hype/contracts/daily-contract-rules";
// The form that sends a sponsored quest to staff: the objective pickers of the
// contract designer, the text, the reward and the credits it takes.
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import {
	SPONSORED_QUEST_LIMITS as L,
	type SponsoredQuestOptions,
} from "@hype/contracts/sponsored-quests";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import { Field } from "@/components/challenges/factory/shared";
import { Credits } from "@/components/core/num";
import { LoadFailed, Note } from "@/components/events/event-contract-lists";
import type { TaskDraft } from "@/components/player-contracts/designer/draft";
import { TaskLine } from "@/components/player-contracts/designer/task-line";
import { blankTask } from "@/components/progression/daily-draft";
import { api } from "@/lib/api-client";

import {
	draftBody,
	draftProblem,
	newSponsorDraft,
	poolOf,
	type SponsorDraft,
	targetKey,
} from "./quest-draft";
import { useSendQuest } from "./use-send-quest";

const digits = (value: string) => value.replace(/\D/g, "");

/** What it costs, and the button that sends it. */
function SendRow({
	balanceCents,
	busy,
	onSend,
	pool,
	problem,
}: {
	balanceCents: number;
	busy: boolean;
	onSend: () => void;
	pool: number | null;
	problem: string | null;
}) {
	return (
		<div className="space-y-3 rounded-lg bg-muted/50 p-3">
			<p className="text-sm">
				{pool === null ? null : (
					<>
						You pay <Credits cents={pool} /> now.{" "}
					</>
				)}
				You have <Credits cents={balanceCents} />. Titan holds the credits until
				the quest ends. What no player earns goes back to you.
			</p>
			{problem ? (
				<p className="text-destructive text-sm" role="status">
					{problem}
				</p>
			) : null}
			<Button
				busy={busy}
				className="w-full sm:w-auto"
				disabled={problem !== null}
				onClick={onSend}
			>
				Pay and send to staff
			</Button>
		</div>
	);
}

function Form({
	law,
	options,
	refresh,
	task,
}: {
	law: PlayerContractOptions;
	options: SponsoredQuestOptions;
	refresh: () => void;
	task: TaskDraft;
}) {
	const id = useId();
	const blank = () => newSponsorDraft(options.targets, task);
	const [draft, setDraft] = useState<SponsorDraft>(blank);
	const change = (patch: Partial<SponsorDraft>) =>
		setDraft((current) => ({ ...current, ...patch }));
	const send = useSendQuest(refresh, () => setDraft(blank()));
	return (
		<div className="space-y-4">
			<Field
				hint="Players see this name with a link."
				htmlFor={`${id}-target`}
				label="Sponsor"
			>
				<OptionSelect
					id={`${id}-target`}
					onValueChange={(target) => change({ target })}
					options={options.targets.map((target) => ({
						label: target.name,
						note: target.kind === "server" ? "Your server" : "Your profile",
						value: targetKey(target),
					}))}
					value={draft.target}
				/>
			</Field>
			<div className="space-y-1.5">
				<p className="font-medium text-sm">Objective and goal</p>
				<TaskLine
					index={0}
					modules={law.modules}
					numbered={false}
					onChange={(next) => change({ task: next })}
					onRemove={null}
					options={{ ...law, servers: [] }}
					paces={false}
					runLimitHours={dailyGoalRange}
					task={draft.task}
				/>
			</div>
			<Field
				hint="Optional: without it the objective is the text. No links."
				htmlFor={`${id}-text`}
				label="Text"
			>
				<Input
					id={`${id}-text`}
					maxLength={L.textMax}
					onChange={(e) => change({ description: e.target.value })}
					value={draft.description}
				/>
			</Field>
			<div className="grid gap-4 sm:grid-cols-3">
				<Field
					hint="Whole dollars, in credits."
					htmlFor={`${id}-reward`}
					label="Reward per player"
				>
					<Input
						className="tabular-nums"
						id={`${id}-reward`}
						inputMode="numeric"
						onChange={(e) => change({ reward: digits(e.target.value) })}
						value={draft.reward}
					/>
				</Field>
				<Field
					hint={`${L.slotsMin} to ${L.slotsMax}.`}
					htmlFor={`${id}-slots`}
					label="Players paid"
				>
					<Input
						className="tabular-nums"
						id={`${id}-slots`}
						inputMode="numeric"
						onChange={(e) => change({ slots: digits(e.target.value) })}
						value={draft.slots}
					/>
				</Field>
				<Field
					hint={`${L.durationMinDays} to ${L.durationMaxDays}, from approval.`}
					htmlFor={`${id}-days`}
					label="Days"
				>
					<Input
						className="tabular-nums"
						id={`${id}-days`}
						inputMode="numeric"
						onChange={(e) => change({ days: digits(e.target.value) })}
						value={draft.days}
					/>
				</Field>
			</div>
			<SendRow
				balanceCents={options.balanceCents}
				busy={send.isPending}
				onSend={() => send.mutate(draftBody(draft))}
				pool={poolOf(draft)}
				problem={draftProblem(draft, options.balanceCents)}
			/>
		</div>
	);
}

/** The form, or why this player cannot sponsor a quest now. */
export function SponsorQuestForm({
	options,
	refresh,
}: {
	options: SponsoredQuestOptions;
	refresh: () => void;
}) {
	const allowed = options.reasons.length === 0;
	const law = useQuery({
		enabled: allowed,
		queryFn: () =>
			api.get<PlayerContractOptions>("/api/player-contracts/options"),
		queryKey: ["player-contracts", "options"],
	});
	if (!allowed) {
		return (
			<ul className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
				{options.reasons.map((reason) => (
					<li key={reason}>{reason}</li>
				))}
			</ul>
		);
	}
	if (options.open >= L.maxOpenPerSponsor) {
		return (
			<Note>
				You have {options.open} open sponsored quests, the most at one time.
				Wait for one to end, or cancel one.
			</Note>
		);
	}
	if (law.isLoadingError) {
		return <LoadFailed onRetry={() => law.refetch()} />;
	}
	if (!law.data) {
		return <Note>Loading the objectives</Note>;
	}
	const task = blankTask(law.data.modules);
	return task ? (
		<Form law={law.data} options={options} refresh={refresh} task={task} />
	) : (
		<Note>The game offers no objectives right now. Try again later.</Note>
	);
}
