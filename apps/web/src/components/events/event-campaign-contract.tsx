"use client";

// One contract of the event's campaign in the event form (#1495): a row with
// what it asks for and what it pays, which opens into the task sentence of
// the contract designer, the name and the rewards.
import { plainText } from "@hype/contracts/colour-codes";
import { EVENT_CAMPAIGN_LIMITS as L } from "@hype/contracts/event-campaign-limits";
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	ArrowDownIcon,
	ArrowUpIcon,
	ChevronDownIcon,
	XIcon,
} from "lucide-react";
import { useId } from "react";

import type { PickedReward } from "@/components/challenges/factory/reward-items";
import { taskInput } from "@/components/player-contracts/designer/draft";
import { TaskLine } from "@/components/player-contracts/designer/task-line";
import { taskSentence } from "@/components/player-contracts/format";
import { formatNumber } from "@/lib/format";

import {
	type ContractDraft,
	contractProblem,
	contractTitle,
} from "./event-campaign-draft";
import { CampaignRewards, type RewardGiver } from "./event-campaign-rewards";
import { FieldBox } from "./event-form-fields";

/** "250 Credits, Mann Co. Supply Crate Key". */
export const rewardLine = (rewards: PickedReward[]): string =>
	rewards
		.map(({ item, quantity }) =>
			quantity > 1
				? `${formatNumber(quantity)} ${plainText(item.name)}`
				: plainText(item.name)
		)
		.join(", ");

/** The text of a closed row: the name, the task in words and the rewards. */
function RowText({
	contract,
	hours,
}: {
	contract: ContractDraft;
	hours: number;
}) {
	const { rewards, task } = contract;
	const problem = contractProblem(contract, hours);
	return (
		<>
			<span className="block font-medium text-sm">
				{contractTitle(contract)}
			</span>
			{task ? (
				<span className="block text-muted-foreground text-xs">
					{taskSentence(taskInput(task))}
				</span>
			) : null}
			{rewards.length > 0 ? (
				<span className="block text-muted-foreground text-xs">
					Reward: {rewardLine(rewards)}
				</span>
			) : null}
			{problem ? (
				<span className="block text-warning text-xs">{problem}.</span>
			) : null}
		</>
	);
}

/** A contract that can no longer change. */
export const FixedContract = ({
	contract,
	hours,
	index,
}: {
	contract: ContractDraft;
	hours: number;
	index: number;
}) => (
	<li className="flex gap-3 rounded-lg bg-tint p-3">
		<span className="text-muted-foreground text-sm tabular-nums">
			{index + 1}.
		</span>
		<div className="min-w-0 flex-1">
			<RowText contract={contract} hours={hours} />
		</div>
	</li>
);

export function CampaignContract({
	contract,
	count,
	giver,
	hours,
	index,
	onChange,
	onMove,
	onRemove,
	onToggle,
	open,
	options,
}: {
	contract: ContractDraft;
	/** How many contracts the campaign has. */
	count: number;
	/** null: the viewer cannot give rewards. */
	giver: RewardGiver | null;
	hours: number;
	index: number;
	onChange: (contract: ContractDraft) => void;
	onMove: (by: -1 | 1) => void;
	onRemove: () => void;
	onToggle: () => void;
	open: boolean;
	/** null while they load. */
	options: PlayerContractOptions | null;
}) {
	const id = useId();
	const { task } = contract;
	const n = index + 1;
	return (
		<li className="rounded-lg bg-tint">
			<div className="flex items-start gap-1 p-1.5">
				<button
					aria-controls={`${id}-edit`}
					aria-expanded={open}
					className="flex min-w-0 flex-1 gap-3 rounded-md p-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={onToggle}
					type="button"
				>
					<span className="text-muted-foreground text-sm tabular-nums">
						{n}.
					</span>
					<span className="min-w-0 flex-1">
						<RowText contract={contract} hours={hours} />
					</span>
					<ChevronDownIcon
						aria-hidden="true"
						className={
							open
								? "size-4 shrink-0 rotate-180 text-muted-foreground"
								: "size-4 shrink-0 text-muted-foreground"
						}
					/>
				</button>
				<Button
					aria-label={`Move contract ${n} up`}
					disabled={index === 0}
					onClick={() => onMove(-1)}
					size="icon-sm"
					type="button"
					variant="ghost"
				>
					<ArrowUpIcon />
				</Button>
				<Button
					aria-label={`Move contract ${n} down`}
					disabled={n === count}
					onClick={() => onMove(1)}
					size="icon-sm"
					type="button"
					variant="ghost"
				>
					<ArrowDownIcon />
				</Button>
				<Button
					aria-label={`Remove contract ${n}`}
					onClick={onRemove}
					size="icon-sm"
					type="button"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</div>
			{open ? (
				<div className="space-y-4 px-3 pb-3" id={`${id}-edit`}>
					{task && options ? (
						<TaskLine
							index={index}
							modules={options.modules}
							onChange={(next) => onChange({ ...contract, task: next })}
							onRemove={null}
							// The campaign counts on the event's server only.
							options={{ ...options, servers: [] }}
							runLimitHours={hours}
							task={task}
						/>
					) : (
						<p className="text-muted-foreground text-sm">
							Loading the designer
						</p>
					)}
					<FieldBox
						htmlFor={`${id}-name`}
						label="Name"
						note="Leave empty to use the words of the task."
					>
						<Input
							id={`${id}-name`}
							maxLength={L.nameMax}
							onChange={(e) => onChange({ ...contract, name: e.target.value })}
							placeholder={contractTitle({ ...contract, name: "" })}
							value={contract.name}
						/>
					</FieldBox>
					{giver ? (
						<fieldset className="space-y-1.5">
							<legend className="font-medium text-sm">
								Reward for this contract
							</legend>
							<CampaignRewards
								giver={giver}
								onChange={(rewards) => onChange({ ...contract, rewards })}
								value={contract.rewards}
							/>
						</fieldset>
					) : null}
				</div>
			) : null}
		</li>
	);
}
