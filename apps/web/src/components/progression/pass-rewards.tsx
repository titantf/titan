"use client";

// The rewards of a battle pass (#6591): a list of levels with an item each.
// A save replaces the whole list and is refused when somebody else saved it
// in the meantime (#5053), like the tasks of a contract (./contract-tasks).
import { plainText } from "@hype/contracts/colour-codes";
import type { ItemDef } from "@hype/contracts/inventory";
import type { AdminCampaignDto } from "@hype/contracts/progression";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { ActionNotice } from "@/components/admin/action-notice";
import { ItemTile } from "@/components/items/item-tile";
import {
	CatalogPickerDialog,
	fromDef,
} from "@/components/items/picker/catalog-pick";
import { QueryView } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { BASE } from "./admin-shared";
import { useOpenForm } from "./open-form";
import {
	nextLevel,
	PASS_REWARD_LIMITS,
	type PassRewardList,
	type RewardRow,
	rewardRows,
	rewardsInput,
	rewardsProblem,
	rowProblem,
} from "./pass-rewards-draft";

const MIN_SEARCH = 3;
/** Nothing is marked in the picker: an item can be on many levels. */
const NONE: readonly string[] = [];

/** Layout only: three levels, never shown. */
const SAMPLE: PassRewardList = {
	items: [1, 2, 3].map((level) => ({
		_id: `sample-${level}`,
		campaignId: "sample",
		id: `sample-${level}`,
		item: { id: "sample", image: "", name: "Common Chest", quality: "Common" },
		itemId: "sample",
		level,
	})),
	version: "sample",
};

const searchCatalog = async (q: string) => {
	const { items } = await api.get<{ items: ItemDef[] }>(
		"/api/inventory/admin/catalog",
		{ q }
	);
	return items;
};

const rewardsChanged = (error: unknown) =>
	error instanceof ApiError && error.code === "REWARDS_CHANGED";

const rowName = ({ item }: RewardRow) =>
	item ? plainText(item.name) : "Item that is gone";

function RewardLine({
	onLevel,
	onRemove,
	row,
	tried,
}: {
	onLevel: (level: string) => void;
	onRemove: () => void;
	row: RewardRow;
	/** Save was pressed: say what is wrong with the level. */
	tried: boolean;
}) {
	const id = useId();
	const name = rowName(row);
	const problem = tried || !row.item ? rowProblem(row) : null;
	return (
		<li className="rounded-lg bg-tint p-2">
			<div className="flex items-center gap-2">
				<Label className="sr-only" htmlFor={id}>
					Level of {name}
				</Label>
				<Input
					aria-describedby={problem ? `${id}-problem` : undefined}
					aria-invalid={problem ? true : undefined}
					autoComplete="off"
					className="w-16 shrink-0 tabular-nums"
					id={id}
					inputMode="numeric"
					onChange={(e) => onLevel(e.target.value)}
					value={row.level}
				/>
				{row.item ? (
					<ItemTile className="bg-background" item={row.item} size={36} />
				) : null}
				<span className="wrap-anywhere line-clamp-2 min-w-0 flex-1 text-sm">
					{name}
				</span>
				<Button
					aria-label={`Remove ${name} from level ${row.level}`}
					onClick={onRemove}
					size="icon-sm"
					type="button"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</div>
			{problem ? (
				<p className="mt-1 text-destructive text-xs" id={`${id}-problem`}>
					{problem}
				</p>
			) : null}
		</li>
	);
}

function RewardsEditor({
	campaign,
	initial,
	loadAgain,
	loading,
	onDone,
}: {
	campaign: AdminCampaignDto;
	initial: PassRewardList;
	/** Reads the saved rewards again; true when that worked. */
	loadAgain: () => Promise<boolean>;
	loading: boolean;
	onDone: () => void;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const [picking, setPicking] = useState(false);
	const [added, setAdded] = useState<string | null>(null);
	const [tried, setTried] = useState(false);
	const { base, change, reset, value: rows } = useOpenForm(initial, rewardRows);
	const save = useMutation({
		mutationFn: () =>
			api.put(`${BASE}/campaigns/${campaign.id}/rewards`, {
				rewards: rewardsInput(rows),
				version: base.version,
			}),
		meta: { silent: true },
		onError: (error) => {
			if (!rewardsChanged(error)) {
				toast.error(
					error instanceof ApiError ? error.message : "Request failed"
				);
			}
		},
		onSuccess: () => {
			toast.success("Battle pass rewards saved");
			queryClient.invalidateQueries({
				queryKey: ["campaign-rewards", campaign.id],
			});
			router.refresh();
			onDone();
		},
	});
	const problem = tried ? rewardsProblem(rows, campaign.enabled) : null;
	const full = rows.length >= PASS_REWARD_LIMITS.rewards;

	const add = (def: ItemDef) => {
		if (full) {
			toast.error(
				`A pass holds ${PASS_REWARD_LIMITS.rewards} rewards at most.`
			);
			return;
		}
		const level = nextLevel(rows);
		change((list) => [
			...list,
			{
				item: {
					id: def.itemId,
					image: def.image,
					name: def.name,
					quality: def.quality,
				},
				itemId: def.itemId,
				key: crypto.randomUUID(),
				level: String(level),
			},
		]);
		setAdded(`Level ${level}: ${plainText(def.name)}`);
	};
	const loadNew = async () => {
		if (await loadAgain()) {
			reset();
			setTried(false);
			save.reset();
		} else {
			toast.error("The new rewards could not be loaded. Try again.");
		}
	};

	return (
		<>
			<form
				className="space-y-3"
				noValidate
				onSubmit={(event) => {
					event.preventDefault();
					setTried(true);
					if (rewardsProblem(rows, campaign.enabled) === null) {
						save.mutate();
					}
				}}
			>
				{rows.length === 0 ? (
					<p className="text-muted-foreground text-sm">No rewards yet.</p>
				) : (
					<ul aria-label="Level and reward" className="space-y-1">
						{rows.map((row) => (
							<RewardLine
								key={row.key}
								onLevel={(level) =>
									change((list) =>
										list.map((other) =>
											other.key === row.key ? { ...other, level } : other
										)
									)
								}
								onRemove={() =>
									change((list) => list.filter(({ key }) => key !== row.key))
								}
								row={row}
								tried={tried}
							/>
						))}
					</ul>
				)}
				{rewardsChanged(save.error) ? (
					<ActionNotice
						action="Load the new rewards"
						busy={loading}
						onAction={loadNew}
						title="These rewards were saved again"
					>
						Somebody saved them after you opened this window, so your changes
						are not saved. Note what you want to keep, then load the new
						rewards.
					</ActionNotice>
				) : null}
				{problem ? (
					<p className="text-destructive text-sm" role="alert">
						{problem}
					</p>
				) : null}
				<div className="flex flex-wrap gap-2">
					<Button
						disabled={full}
						onClick={() => {
							setAdded(null);
							setPicking(true);
						}}
						size="sm"
						type="button"
						variant="outline"
					>
						<PlusIcon aria-hidden />
						Add rewards
					</Button>
					<Button busy={save.isPending} size="sm" type="submit">
						Save rewards
					</Button>
				</div>
			</form>
			{/* Outside the form: Enter in the search must not save the rewards. */}
			<CatalogPickerDialog
				description="Search the catalogue by name. Each tap adds the item one level higher; you can change the level after."
				footer={added ? `Added. ${added}` : "Nothing added yet"}
				minSearch={MIN_SEARCH}
				onOpenChange={setPicking}
				onToggle={add}
				open={picking}
				picked={NONE}
				queryKey={(q) => ["inventory", "admin-catalog", q]}
				search={searchCatalog}
				title={`Rewards of ${campaign.name}`}
				toItem={fromDef}
			/>
		</>
	);
}

/** The button of one pass in the list, with the editor of its rewards. */
export function PassRewards({ campaign }: { campaign: AdminCampaignDto }) {
	const [open, setOpen] = useState(false);
	const rewards = useQuery({
		enabled: open,
		queryFn: () =>
			api.get<PassRewardList>(`${BASE}/campaigns/${campaign.id}/rewards`),
		queryKey: ["campaign-rewards", campaign.id],
	});
	return (
		<>
			<Button
				aria-label={`Rewards of ${campaign.name}`}
				onClick={() => setOpen(true)}
				size="sm"
				type="button"
				variant="outline"
			>
				Rewards
			</Button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent className="sm:max-w-xl">
					<DialogHeader>
						<DialogTitle>Rewards of {campaign.name}</DialogTitle>
						<DialogDescription>
							A player gets a reward on reaching its level. A reward added to a
							level that a player has passed already is not paid to that player.
						</DialogDescription>
					</DialogHeader>
					<QueryView
						data={rewards.data}
						error={rewards.error}
						label="Loading the rewards"
						onRetry={() => rewards.refetch()}
						sample={SAMPLE}
					>
						{(data, isSample) => (
							<RewardsEditor
								campaign={campaign}
								initial={data}
								key={isSample ? "sample" : campaign.id}
								loadAgain={async () => (await rewards.refetch()).isSuccess}
								loading={rewards.isFetching}
								onDone={() => setOpen(false)}
							/>
						)}
					</QueryView>
				</DialogContent>
			</Dialog>
		</>
	);
}
