"use client";

import type { CasinoItem } from "@hype/contracts/casino";
import {
	GUILD_POOL,
	type GuildPoolAdded,
	type GuildPoolItem,
	type GuildPool as Pool,
} from "@hype/contracts/guild-pool";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GiftIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { NewGiveawayDialog } from "@/components/casino/new-giveaway-dialog";
import { itemsLine, POOL_ADD } from "@/components/casino/pick-limit";
import {
	StakePicker,
	useInvalidateStakeItems,
} from "@/components/casino/stake-picker";
import { UserChip } from "@/components/casino/user-chip";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { countLabel, formatNumber } from "@/lib/format";
import { GIVEAWAYS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

/** Under the giveaways: starting one, or its end, changes the pool. */
const POOL_KEY = [...GIVEAWAYS_KEY, "guild-pool"] as const;

/** Items drawn before "Show all": a pool holds up to 1,000. */
const SHOWN = 12;

function PoolRow({ item }: { item: GuildPoolItem }) {
	return (
		<li className="flex min-w-0 items-center gap-3">
			<ItemTile className="shrink-0" item={item} size="sm" />
			<div className="min-w-0 space-y-0.5">
				<p className="truncate font-semibold text-sm">
					<ColouredText text={item.name} />
				</p>
				<div className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
					<UserChip marks={false} user={item.giver} />
					<span className="shrink-0">
						<RelativeTime date={item.addedAt} />
					</span>
				</div>
			</div>
		</li>
	);
}

function AddDialog({
	onOpenChange,
	open,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const queryClient = useQueryClient();
	const invalidateStakeItems = useInvalidateStakeItems();
	const [items, setItems] = useState<CasinoItem[]>([]);
	const add = useMutation({
		mutationFn: () =>
			api.post<GuildPoolAdded>("/api/casino/guild-pool", {
				itemIds: items.map(({ id }) => id),
			}),
		onError: (error) => toast.error(error.message),
		onSuccess: ({ added }) => {
			toast.success(`Added ${countLabel(added, "item")} to the prize pool`);
			setItems([]);
			onOpenChange(false);
			queryClient.invalidateQueries({ queryKey: POOL_KEY });
			invalidateStakeItems();
		},
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-3xl">
				<DialogHeader>
					<DialogTitle>Add to the prize pool</DialogTitle>
					<DialogDescription>
						Officers and the Guildmaster give these items away to members of the
						guild. You can enter those giveaways too.
					</DialogDescription>
				</DialogHeader>
				{open ? (
					<StakePicker
						bulk
						maxItems={GUILD_POOL.maxAdd}
						onChange={setItems}
						picked={items}
					/>
				) : null}
				<DialogFooter className="sm:items-center">
					<Button
						busy={add.isPending}
						disabled={items.length === 0}
						onClick={() => add.mutate()}
					>
						Add to the pool
					</Button>
					{/* Last in the column so a phone shows it above the button. */}
					<div className="text-xs sm:order-first sm:mr-auto">
						<p className="font-semibold">You cannot take these items back.</p>
						<p className="text-muted-foreground">
							{itemsLine(items.length, GUILD_POOL.maxAdd, POOL_ADD)}
						</p>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/**
 * The prize pool of the viewer's own guild (#6339): what is in it, who added
 * it, and the two things to do with it. Members only.
 */
export function GuildPool({ initial }: { initial: Pool | null }) {
	const [adding, setAdding] = useState(false);
	const [giving, setGiving] = useState(false);
	const [all, setAll] = useState(false);
	const { data } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<Pool>("/api/casino/guild-pool"),
		queryKey: POOL_KEY,
		// Nothing to ask for again without an answer (a player under 18).
		refetchInterval: livePoll<Pool>((pool) => (pool ? 60_000 : false)),
		retry: false,
	});
	if (!data) {
		return null;
	}
	const { canGive, items } = data;
	const shown = all ? items : items.slice(0, SHOWN);
	return (
		<section
			aria-labelledby="guild-pool-title"
			className="space-y-4 rounded-2xl bg-card p-4 sm:p-5"
			id="prize-pool"
		>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2
					className="font-display font-extrabold text-xl uppercase leading-none"
					id="guild-pool-title"
				>
					Prize pool
					{items.length > 0 ? (
						<span className="ml-2 text-muted-foreground tabular-nums">
							{formatNumber(items.length)}
						</span>
					) : null}
				</h2>
				<div className="flex flex-wrap gap-2">
					{canGive && items.length > 0 ? (
						<Button onClick={() => setGiving(true)} size="sm">
							<GiftIcon /> Give items away
						</Button>
					) : null}
					<Button onClick={() => setAdding(true)} size="sm" variant="secondary">
						<PlusIcon /> Add items
					</Button>
				</div>
			</div>
			{items.length > 0 ? (
				<ul className="grid gap-3 sm:grid-cols-2">
					{shown.map((item) => (
						<PoolRow item={item} key={item.id} />
					))}
				</ul>
			) : (
				<p className="text-muted-foreground text-sm">
					Nothing in it yet. Items you add are given away to members of your
					guild.
				</p>
			)}
			{shown.length < items.length ? (
				<Button onClick={() => setAll(true)} size="sm" variant="secondary">
					Show all {formatNumber(items.length)}
				</Button>
			) : null}
			<AddDialog onOpenChange={setAdding} open={adding} />
			{canGive ? (
				<NewGiveawayDialog
					onOpenChange={setGiving}
					open={giving}
					pool={items}
				/>
			) : null}
		</section>
	);
}
