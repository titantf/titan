"use client";

// Everything of a daily contract but its objective (#1699): the wording, the
// difficulty or rarity, the reward, the time limit, how often it drops and
// between which dates.
import {
	DAILY_CONTRACT_LIMITS as D,
	DAILY_RARITIES,
	DAILY_RARITY_RULES,
	DAILY_SCOPE_LABELS,
	type DailyFrequency,
	type DailyRarity,
	type DailyScope,
	dailyRarity,
} from "@hype/contracts/daily-contract-rules";
import { qualityColor } from "@hype/contracts/items";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import {
	OptionSelect,
	type PickOption,
} from "@hype/ui/components/option-select";
import { Switch } from "@hype/ui/components/switch";
import { Textarea } from "@hype/ui/components/textarea";
import { useId } from "react";
import { Field } from "@/components/challenges/factory/shared";
import { DateField } from "@/components/core/date-field";
import type { useZonedInput } from "@/hooks/use-zoned-input";
import { formatNumberFull } from "@/lib/format";
import { zonePlace } from "@/lib/zone";

import type { DailyDraft } from "./daily-draft";

type OnChange = (patch: Partial<DailyDraft>) => void;
type DateState = ReturnType<typeof useZonedInput>;

type Difficulty = "hard" | "normal" | DailyRarity;

const DIFFICULTIES: PickOption<Difficulty>[] = [
	{ label: "Normal", value: "normal" },
	{ label: "Hard", value: "hard" },
];

/** What a rarity does, from its rules: "1.5 times the reward, 25% of the chance". */
const RARITIES = DAILY_RARITIES.map((rarity): PickOption<Difficulty> => {
	const { dropWeight, rewardFactor } = DAILY_RARITY_RULES[rarity];
	return {
		label: rarity,
		mark: { color: qualityColor(rarity) },
		note: `${rewardFactor} times the reward, ${Math.round(dropWeight * 100)}% of the chance`,
		value: rarity,
	};
});

/** Both in one list: a soft grey dot keeps the names lined up. */
const DIFFICULTIES_AND_RARITIES = [
	...DIFFICULTIES.map((option) => ({ ...option, mark: { color: null } })),
	...RARITIES,
];

const REWARDS = [
	{ label: "The usual reward of its difficulty", value: "usual" },
	{ label: "Its own reward", value: "own" },
] as const;

const FREQUENCIES: { label: string; note: string; value: DailyFrequency }[] = [
	{ label: "Rarely", note: "A quarter of the usual chance", value: "rare" },
	{ label: "Normal", note: "The usual chance", value: "normal" },
	{ label: "Often", note: "Three times the usual chance", value: "often" },
];

const SCOPES: { label: string; note: string; value: DailyScope }[] = [
	{
		label: DAILY_SCOPE_LABELS.player,
		note: "Everyone has their own",
		value: "player",
	},
	{
		label: DAILY_SCOPE_LABELS.server,
		note: "All players of a server, starts again every day",
		value: "server",
	},
	{
		label: DAILY_SCOPE_LABELS.team,
		note: "RED and BLU of a server, starts again every day",
		value: "team",
	},
	{
		label: DAILY_SCOPE_LABELS.party,
		note: "The members of a party",
		value: "party",
	},
];

const OLD_WORDS =
	"The objective changed. Check that these words still fit, or clear them to use the words of the objective.";

export function DailyDescription({
	draft,
	onChange,
	stale,
}: {
	draft: DailyDraft;
	onChange: OnChange;
	/** The objective changed, the words did not. */
	stale: boolean;
}) {
	const id = useId();
	return (
		<Field
			hint={stale ? OLD_WORDS : "Empty: the words of the objective."}
			htmlFor={id}
			label="Description"
		>
			<Textarea
				id={id}
				maxLength={D.descriptionMax}
				onChange={(e) => onChange({ description: e.target.value })}
				rows={2}
				value={draft.description}
			/>
		</Field>
	);
}

const PAY = [
	{ key: "xp", label: "XP", max: D.xpMax },
	{ key: "gems", label: "Gems", max: D.gemsMax },
	{ key: "battlepassXp", label: "Battle pass XP", max: D.battlepassXpMax },
] as const;

function OwnReward({
	draft,
	onChange,
}: {
	draft: DailyDraft;
	onChange: OnChange;
}) {
	const id = useId();
	return (
		<div className="grid gap-3 sm:grid-cols-3">
			{PAY.map(({ key, label, max }) => (
				<Field
					hint={`Up to ${formatNumberFull(max)}`}
					htmlFor={`${id}-${key}`}
					key={key}
					label={label}
				>
					<Input
						className="tabular-nums"
						id={`${id}-${key}`}
						inputMode="numeric"
						onChange={(e) =>
							onChange({ [key]: e.target.value.replace(/\D/g, "") })
						}
						placeholder="0"
						value={draft[key]}
					/>
				</Field>
			))}
		</div>
	);
}

function DateRow({
	hint,
	label,
	state,
}: {
	hint: string;
	label: string;
	state: DateState;
}) {
	const id = useId();
	return (
		<Field
			hint={hint}
			htmlFor={id}
			label={`${label} (${zonePlace(state.zone)})`}
		>
			<DateField
				id={id}
				kind="datetime"
				onChange={state.onChange}
				value={state.value}
			/>
		</Field>
	);
}

export function DailyFields({
	draft,
	ends,
	onChange,
	starts,
}: {
	draft: DailyDraft;
	ends: DateState;
	onChange: OnChange;
	starts: DateState;
}) {
	const id = useId();
	const group = draft.scope !== "player";
	// A group contract does not drop, so it has no rarity.
	const rarity = group ? null : draft.rarity;
	return (
		<>
			<Field
				hint={
					group
						? "They fill one goal together, so set a higher one. It does not drop: it is open to everyone while it is on."
						: undefined
				}
				htmlFor={`${id}-scope`}
				label="Who fills it"
			>
				<OptionSelect
					id={`${id}-scope`}
					onValueChange={(scope) => onChange({ scope })}
					options={SCOPES}
					value={draft.scope}
				/>
			</Field>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field
					htmlFor={`${id}-hard`}
					label={group ? "Difficulty" : "Difficulty or rarity"}
				>
					<OptionSelect
						id={`${id}-hard`}
						onValueChange={(value) =>
							onChange({ hard: value === "hard", rarity: dailyRarity(value) })
						}
						options={group ? DIFFICULTIES : DIFFICULTIES_AND_RARITIES}
						value={rarity ?? (draft.hard ? "hard" : "normal")}
					/>
				</Field>
				{group ? null : (
					<Field htmlFor={`${id}-often`} label="How often it drops">
						<OptionSelect
							id={`${id}-often`}
							onValueChange={(frequency) => onChange({ frequency })}
							options={FREQUENCIES}
							value={draft.frequency}
						/>
					</Field>
				)}
			</div>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field
					hint={
						rarity
							? "The rarity pays more than this: the card shows how much."
							: undefined
					}
					htmlFor={`${id}-reward`}
					label="Reward"
				>
					<OptionSelect
						id={`${id}-reward`}
						onValueChange={(value) => onChange({ ownReward: value === "own" })}
						options={REWARDS}
						value={draft.ownReward ? "own" : "usual"}
					/>
				</Field>
				<Field
					hint="Empty: no limit. It starts when a player gets the contract."
					htmlFor={`${id}-limit`}
					label="Time limit (hours)"
				>
					<Input
						className="tabular-nums"
						id={`${id}-limit`}
						inputMode="numeric"
						onChange={(e) =>
							onChange({ timeLimitHours: e.target.value.replace(/\D/g, "") })
						}
						value={draft.timeLimitHours}
					/>
				</Field>
			</div>
			{draft.ownReward ? <OwnReward draft={draft} onChange={onChange} /> : null}
			<div className="grid gap-4 sm:grid-cols-2">
				<DateRow hint="Empty: right away." label="Starts" state={starts} />
				<DateRow hint="Empty: no end." label="Ends" state={ends} />
			</div>
			{group ? null : (
				<div className="flex items-center justify-between gap-3 rounded-lg bg-tint p-3">
					<div>
						<Label htmlFor={`${id}-plus`}>Only for Titan+ members</Label>
						<p className="text-muted-foreground text-xs">
							Others see it locked. It pays more than the reward you set: the
							card shows how much.
						</p>
					</div>
					<Switch
						checked={draft.plusOnly}
						id={`${id}-plus`}
						onCheckedChange={(plusOnly) => onChange({ plusOnly })}
					/>
				</div>
			)}
			<div className="flex items-center justify-between gap-3 rounded-lg bg-tint p-3">
				<div>
					<Label htmlFor={`${id}-on`}>Turned on</Label>
					<p className="text-muted-foreground text-xs">
						Players can only get it while it is on.
					</p>
				</div>
				<Switch
					checked={draft.enabled}
					id={`${id}-on`}
					onCheckedChange={(enabled) => onChange({ enabled })}
				/>
			</div>
		</>
	);
}
