"use client";

// The contracts of an event, in the event form (#1495). They are the event's
// own campaign: they count on the event's server only, a player gets them by
// joining that server while the event runs, and they close when it ends.
// There is nothing to pay and no code to type.
import { EVENT_CAMPAIGN_LIMITS as L } from "@hype/contracts/event-campaign-limits";
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Textarea } from "@hype/ui/components/textarea";
import { useQuery } from "@tanstack/react-query";
import { CopyIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { PickerShell } from "@/components/admin/pickers/picker-shell";
import { PictureField } from "@/components/core/picture-field";
import { TemplatePicker } from "@/components/player-contracts/designer/template-picker";
import type { ContractTemplate } from "@/components/player-contracts/designer/templates";
import { api } from "@/lib/api-client";

import {
	CampaignContract,
	FixedContract,
	rewardLine,
} from "./event-campaign-contract";
import {
	blankContract,
	type CampaignDraft,
	type ContractDraft,
	hasContracts,
	movedContract,
	withContracts,
	withPastEvent,
	withTemplate,
} from "./event-campaign-draft";
import {
	CampaignRewards,
	type RewardGiver,
	RewardPlayers,
	useRewardGiver,
} from "./event-campaign-rewards";
import { LoadFailed, Note, PastContracts } from "./event-contract-lists";
import { FieldBox } from "./event-form-fields";

/** The element the form moves focus to when the campaign has a problem. */
export const CAMPAIGN_FIELD_ID = "event-campaign";

const INTRO =
	"Give players something to do at your event. The contracts count on the event's server only. Players get them by joining that server while the event runs, and they close when the event ends.";

const finishLabel = (count: number, total: number) =>
	count === total ? `All ${total} contracts` : `${count} of ${total} contracts`;

/** What the campaign pays on top of its contracts, and for how many of them. */
function FinishReward({
	draft,
	giver,
	onChange,
}: {
	draft: CampaignDraft;
	giver: RewardGiver;
	onChange: (patch: Partial<CampaignDraft>) => void;
}) {
	const total = draft.contracts.length;
	const counts = Array.from({ length: total }, (_, i) => total - i);
	return (
		<fieldset className="space-y-3 md:col-span-2">
			<legend className="font-medium text-sm">
				Reward for finishing the campaign
			</legend>
			<CampaignRewards
				giver={giver}
				onChange={(finishRewards) => onChange({ finishRewards })}
				value={draft.finishRewards}
			/>
			{draft.finishRewards.length > 0 && total > 1 ? (
				<FieldBox htmlFor="campaign-count" label="Players must finish">
					<OptionSelect
						id="campaign-count"
						onValueChange={(value) => {
							const count = Number(value);
							onChange({ finishCount: count === total ? 0 : count });
						}}
						options={counts.map((count) => ({
							label: finishLabel(count, total),
							value: String(count),
						}))}
						value={String(
							draft.finishCount > 0 && draft.finishCount < total
								? draft.finishCount
								: total
						)}
					/>
				</FieldBox>
			) : null}
		</fieldset>
	);
}

/** The name, description and picture; they can change at any time. */
function CampaignText({
	draft,
	onChange,
	title,
}: {
	draft: CampaignDraft;
	onChange: (patch: Partial<CampaignDraft>) => void;
	title: string;
}) {
	return (
		<>
			<FieldBox
				htmlFor="campaign-name"
				label="Campaign name"
				note="Leave empty to use the title of the event."
			>
				<Input
					id="campaign-name"
					maxLength={L.nameMax}
					onChange={(e) => onChange({ name: e.target.value })}
					placeholder={title.trim().slice(0, L.nameMax)}
					value={draft.name}
				/>
			</FieldBox>
			<FieldBox
				htmlFor="campaign-image"
				label="Campaign picture"
				note="Leave empty to use the banner of the event."
			>
				<PictureField
					id="campaign-image"
					onChange={(image) => onChange({ image })}
					value={draft.image}
				/>
			</FieldBox>
			<FieldBox
				htmlFor="campaign-description"
				label="Campaign description"
				wide
			>
				<Textarea
					id="campaign-description"
					maxLength={L.descriptionMax}
					onChange={(e) => onChange({ description: e.target.value })}
					rows={2}
					value={draft.description}
				/>
			</FieldBox>
		</>
	);
}

/** The name, the picture, what finishing it all pays, and Remove. */
function CampaignSettings({
	draft,
	giver,
	onChange,
	title,
}: {
	draft: CampaignDraft;
	giver: RewardGiver | null;
	onChange: (draft: CampaignDraft | null) => void;
	title: string;
}) {
	const { finishRewards, fixed } = draft;
	const patch = (next: Partial<CampaignDraft>) =>
		onChange({ ...draft, ...next });
	return (
		<>
			<CampaignText draft={draft} onChange={patch} title={title} />
			{giver && !fixed ? (
				<FinishReward draft={draft} giver={giver} onChange={patch} />
			) : null}
			{giver?.held && !fixed ? (
				<RewardPlayers draft={draft} held={giver.held} onChange={patch} />
			) : null}
			{fixed && finishRewards.length > 0 ? (
				<p className="text-sm md:col-span-2">
					Reward for finishing the campaign: {rewardLine(finishRewards)}
				</p>
			) : null}
			<div className="md:col-span-2">
				<Button
					onClick={() => onChange(null)}
					size="sm"
					type="button"
					variant="outline"
				>
					Remove the campaign
				</Button>
			</div>
		</>
	);
}

/** A blank contract, a template, or the contracts of a past event. */
function AddContracts({
	full,
	onBlank,
	onCopy,
	onTemplate,
	options,
}: {
	full: boolean;
	onBlank: () => void;
	onCopy: () => void;
	onTemplate: (template: ContractTemplate) => void;
	options: PlayerContractOptions | null;
}) {
	return (
		<div className="flex flex-wrap items-center gap-2 md:col-span-2">
			<Button
				disabled={full || !options}
				onClick={onBlank}
				size="sm"
				type="button"
			>
				<PlusIcon />
				Add a contract
			</Button>
			{options && !full ? (
				<TemplatePicker modules={options.modules} onPick={onTemplate} />
			) : null}
			<Button
				disabled={full || !options}
				onClick={onCopy}
				size="sm"
				type="button"
				variant="outline"
			>
				<CopyIcon />
				Copy from a past event
			</Button>
			{full ? (
				<p className="text-muted-foreground text-xs">
					A campaign has at most {L.contractsMax} contracts.
				</p>
			) : null}
		</div>
	);
}

/** The contracts in order, each a row that opens for editing. */
function ContractList({
	draft: { contracts, fixed },
	giver,
	hours,
	onChange,
	onOpen,
	openKey,
	options,
}: {
	draft: CampaignDraft;
	giver: RewardGiver | null;
	hours: number;
	onChange: (contracts: ContractDraft[]) => void;
	onOpen: (key: string | null) => void;
	/** The contract that is open for editing. */
	openKey: string | null;
	options: PlayerContractOptions | null;
}) {
	return (
		<ol className="space-y-2 md:col-span-2">
			{contracts.map((contract, index) =>
				fixed ? (
					<FixedContract
						contract={contract}
						hours={hours}
						index={index}
						key={contract.key}
					/>
				) : (
					<CampaignContract
						contract={contract}
						count={contracts.length}
						giver={giver}
						hours={hours}
						index={index}
						key={contract.key}
						onChange={(next) =>
							onChange(contracts.map((c) => (c.key === next.key ? next : c)))
						}
						onMove={(by) => onChange(movedContract(contracts, index, by))}
						onRemove={() =>
							onChange(contracts.filter((c) => c.key !== contract.key))
						}
						onToggle={() =>
							onOpen(openKey === contract.key ? null : contract.key)
						}
						open={openKey === contract.key}
						options={options}
					/>
				)
			)}
		</ol>
	);
}

const STARTED_NOTE =
	"A player already has this campaign, so its contracts and rewards stay as they are. You can still change its name, description and picture.";
const LOCKED_NOTE =
	"Someone else gives the rewards of this campaign from their own items, so only they can change its contracts and rewards. You can still change its name, description and picture.";

export function EventCampaignField({
	draft,
	error,
	hours,
	maxQuantity,
	onChange,
	title,
}: {
	/** null: the event has no campaign. */
	draft: CampaignDraft | null;
	/** Why the form could not be saved, when it is about the campaign. */
	error: ReactNode;
	/** How long the event runs. */
	hours: number;
	/**
	 * The most of one reward item from the catalogue. 0: the viewer is not
	 * staff and gives items of their own.
	 */
	maxQuantity: number;
	onChange: (draft: CampaignDraft | null) => void;
	/** The title of the event: the name a campaign has without its own. */
	title: string;
}) {
	const [copying, setCopying] = useState(false);
	/** The contract that is open for editing. */
	const [openKey, setOpenKey] = useState<string | null>(null);
	const optionsQuery = useQuery({
		queryFn: () =>
			api.get<PlayerContractOptions>("/api/player-contracts/options"),
		queryKey: ["player-contracts", "options"],
	});
	const options = optionsQuery.data ?? null;
	const giver = useRewardGiver(draft, maxQuantity);
	const contracts = draft?.contracts ?? [];
	const fixed = draft?.fixed ?? false;
	const fixedNote = draft?.locked ? LOCKED_NOTE : STARTED_NOTE;
	const addBlank = () => {
		const contract = options && blankContract(options.modules);
		if (contract) {
			onChange(withContracts(draft, [contract]));
			setOpenKey(contract.key);
		}
	};

	return (
		<div
			className="grid gap-4 outline-none md:col-span-2 md:grid-cols-2"
			id={CAMPAIGN_FIELD_ID}
			tabIndex={-1}
		>
			<p className="text-muted-foreground text-sm md:col-span-2">{INTRO}</p>
			{fixed ? (
				<div className="md:col-span-2">
					<Note>{fixedNote}</Note>
				</div>
			) : null}
			{hasContracts(draft) ? (
				<ContractList
					draft={draft}
					giver={giver}
					hours={hours}
					onChange={(next) => onChange({ ...draft, contracts: next })}
					onOpen={setOpenKey}
					openKey={openKey}
					options={options}
				/>
			) : null}
			{fixed ? null : (
				<AddContracts
					full={contracts.length >= L.contractsMax}
					onBlank={addBlank}
					onCopy={() => setCopying(true)}
					onTemplate={(template) => onChange(withTemplate(draft, template))}
					options={options}
				/>
			)}
			{optionsQuery.isError ? (
				<div className="md:col-span-2">
					<LoadFailed onRetry={() => optionsQuery.refetch()} />
				</div>
			) : null}
			{error ? <div className="md:col-span-2">{error}</div> : null}
			{hasContracts(draft) ? (
				<CampaignSettings
					draft={draft}
					giver={giver}
					onChange={onChange}
					title={title}
				/>
			) : null}
			<PickerShell
				description="Its contracts are added to this event. You can change them after."
				onOpenChange={setCopying}
				open={copying}
				title="Copy from a past event"
			>
				<PastContracts
					onPick={(event) => {
						if (options) {
							onChange(withPastEvent(draft, event, options, maxQuantity > 0));
						}
						setCopying(false);
					}}
				/>
			</PickerShell>
		</div>
	);
}
