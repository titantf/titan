"use client";

import type { HuntItem, HuntRunView, StaffHunts } from "@hype/contracts/hunt";
import { HUNT_KEEP_MINUTES } from "@hype/contracts/hunt-limits";
import {
	HUNT_RUN_LIMITS,
	type HuntSettingsSave,
} from "@hype/contracts/hunt-run";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Switch } from "@hype/ui/components/switch";
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "lucide-react";

import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { ItemPicture } from "@/components/items/item-picture";
import { useSavedForm } from "@/hooks/use-saved-form";
import { storedMeanwhile } from "@/lib/edit-conflict";
import { formatViewerDateTime } from "@/lib/utc";

import {
	addablePrizes,
	movedPrize,
	type RunDraft,
	type RunNumber,
	runDraftOf,
	runInputOf,
	runNumberWrong,
	sameRun,
} from "./run-draft";

interface NumberRow {
	field: RunNumber;
	label: string;
	text: string;
	unit: string;
}

const START_NUMBERS: readonly NumberRow[] = [
	{
		field: "restDays",
		label: "Time between hunts",
		text: "From the end of one hunt to the start of the next.",
		unit: "days",
	},
	{
		field: "lengthDays",
		label: "Longest hunt",
		text: "After this the player with the most cards wins. A hunt that runs keeps the end it has.",
		unit: "days",
	},
];

const RETURN_NUMBERS: readonly NumberRow[] = [
	{
		field: "warnDays",
		label: "Notice",
		text: "Days without play until the holder gets a notice.",
		unit: "days",
	},
	{
		field: "returnDays",
		label: "Card goes back",
		text: "Days without play until the card leaves. Must be more than the notice.",
		unit: "days",
	},
	{
		field: "newHolderHours",
		label: "New holder",
		text: "A new holder has at least this long to play.",
		unit: "hours",
	},
];

function NumberRows({
	draft,
	onChange,
	rows,
}: {
	draft: RunDraft;
	onChange: (change: Partial<RunDraft>) => void;
	rows: readonly NumberRow[];
}) {
	return rows.map(({ field, label, text, unit }) => {
		const { max, min } = HUNT_RUN_LIMITS[field];
		return (
			<SettingRow
				description={`${text} ${min} to ${max}.`}
				id={`hunts-${field}`}
				key={field}
				label={label}
			>
				<Input
					aria-invalid={runNumberWrong(draft, field)}
					aria-label={`${label}, ${min} to ${max}`}
					className="w-20 tabular-nums"
					inputMode="numeric"
					max={max}
					min={min}
					onChange={(event) => onChange({ [field]: event.target.value })}
					required
					step={1}
					type="number"
					value={draft[field]}
				/>
				<span className="text-muted-foreground text-sm">{unit}</span>
			</SettingRow>
		);
	});
}

/** The prizes of the hunts to come, in order. */
function PrizeQueue({
	addable,
	onChange,
	queue,
}: {
	addable: readonly HuntItem[];
	onChange: (queue: HuntItem[]) => void;
	queue: readonly HuntItem[];
}) {
	const full = queue.length >= HUNT_RUN_LIMITS.queue;
	return (
		<div className="space-y-3 py-3">
			<div className="space-y-0.5">
				<p className="font-medium text-sm">Prizes, the next one first</p>
				<p className="text-muted-foreground text-xs">
					Iconic items nobody has or had. No hunt starts by itself without one.
				</p>
			</div>
			{queue.length === 0 ? (
				<p className="text-sm">No prize is waiting.</p>
			) : (
				<ol className="space-y-1">
					{queue.map((item, index) => (
						<li
							className="flex items-center gap-2 rounded-xl bg-tint px-2 py-1.5 text-sm"
							key={item.itemId}
						>
							<ItemPicture
								alt=""
								className="size-10 shrink-0 object-contain"
								item={item}
								size={40}
							/>
							<span className="min-w-0 flex-1 break-words font-medium">
								{item.name}
							</span>
							<Button
								aria-label={`Move ${item.name} up`}
								disabled={index === 0}
								onClick={() => onChange(movedPrize(queue, index, -1))}
								size="icon"
								type="button"
								variant="ghost"
							>
								<ArrowUpIcon aria-hidden />
							</Button>
							<Button
								aria-label={`Move ${item.name} down`}
								disabled={index === queue.length - 1}
								onClick={() => onChange(movedPrize(queue, index, 1))}
								size="icon"
								type="button"
								variant="ghost"
							>
								<ArrowDownIcon aria-hidden />
							</Button>
							<Button
								aria-label={`Take ${item.name} out`}
								onClick={() =>
									onChange(queue.filter(({ itemId }) => itemId !== item.itemId))
								}
								size="icon"
								type="button"
								variant="ghost"
							>
								<XIcon aria-hidden />
							</Button>
						</li>
					))}
				</ol>
			)}
			{addable.length === 0 || full ? null : (
				<OptionSelect
					aria-label="Add a prize"
					onValueChange={(id) => {
						const item = addable.find(({ itemId }) => itemId === id);
						if (item) {
							onChange([...queue, item]);
						}
					}}
					options={addable.map(({ itemId, name }) => ({
						label: name,
						value: itemId,
					}))}
					placeholder="Add a prize"
					value=""
				/>
			)}
		</div>
	);
}

/** When the next hunt starts, in words. */
function nextLine(run: HuntRunView): string {
	if (run.nextAt) {
		return `The next hunt starts ${formatViewerDateTime(run.nextAt)}, or soon after.`;
	}
	return run.auto && run.queue.length === 0
		? "No hunt starts by itself: no prize is waiting."
		: "One hunt runs at a time. The next one starts after its rest.";
}

/**
 * What the hunts do by themselves (#2027): both switches, the days and the
 * queue of prizes, saved together. What is typed stays when `run` changes.
 */
export function HuntRunSettings({
	busy,
	onSave,
	prizes,
	reload,
	run,
}: {
	busy: boolean;
	onSave: (
		input: HuntSettingsSave,
		then: {
			onError: (error: unknown) => void;
			onSuccess: (answer: StaffHunts) => void;
		}
	) => void;
	prizes: readonly HuntItem[];
	/** The settings as they are stored now. */
	reload: () => Promise<HuntRunView | undefined>;
	run: HuntRunView;
}) {
	const edit = useSavedForm(run, runDraftOf);
	const { base, draft, setDraft } = edit;
	const set = (change: Partial<RunDraft>) =>
		setDraft((old) => ({ ...old, ...change }));
	const next = runInputOf(draft);
	/** Somebody else was faster: start from theirs, with what is typed here. */
	const refused = async (error: unknown) => {
		const now = storedMeanwhile(error) && (await reload());
		if (now) {
			edit.saved(runDraftOf(base), now);
		}
	};
	return (
		<SettingsCard
			description={run.auto ? nextLine(run) : "Hunts only start by hand now."}
			id="hunts-settings"
			title="What runs by itself"
		>
			<form
				className="divide-y"
				onSubmit={(event) => {
					event.preventDefault();
					if (next) {
						onSave(
							{ ...next, seen: runInputOf(runDraftOf(base)) ?? undefined },
							{
								onError: refused,
								onSuccess: (answer) => edit.saved(draft, answer.run),
							}
						);
					}
				}}
			>
				<SettingRow
					description="The next hunt starts by itself with the first prize below. You can still start one by hand."
					id="hunts-auto"
					label="Start hunts"
				>
					<Switch
						aria-label="Start hunts"
						checked={draft.auto}
						onCheckedChange={(auto) => set({ auto })}
					/>
				</SettingRow>
				<NumberRows draft={draft} onChange={set} rows={START_NUMBERS} />
				<PrizeQueue
					addable={addablePrizes(draft, run, prizes)}
					onChange={(queue) => set({ queue })}
					queue={draft.queue}
				/>
				<SettingRow
					description={`Cards of the running hunt go back when their holder does not play for ${HUNT_KEEP_MINUTES} minutes in time. Look at the list below first.`}
					id="hunts-returns"
					label="Put cards back into play"
				>
					<Switch
						aria-label="Put cards back into play"
						checked={draft.returns}
						onCheckedChange={(returns) => set({ returns })}
					/>
				</SettingRow>
				<NumberRows draft={draft} onChange={set} rows={RETURN_NUMBERS} />
				<div className="pt-3">
					<Button
						busy={busy}
						className="h-10 px-4"
						disabled={!next || sameRun(next, base)}
						type="submit"
					>
						Save
					</Button>
				</div>
			</form>
		</SettingsCard>
	);
}
