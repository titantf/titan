"use client";

// The item picking of every casino game (coinflip, Super Jackpot, lottery,
// giveaways) on the site's shared item picker (#937). Each copy the player
// can stake is listed; one the game cannot take shows greyed out with the
// reason. A computer shows the picker in the dialog, a phone opens it as a
// bottom drawer.

import type { CasinoItem, CasinoStakeGroups } from "@hype/contracts/casino";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import {
	keepPreviousData,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { ListChecksIcon } from "lucide-react";
import {
	type Dispatch,
	type ReactNode,
	type SetStateAction,
	useMemo,
	useState,
} from "react";

import { Credits } from "@/components/core/num";
import { INVENTORY_KEY } from "@/components/inventory/hooks";
import { ItemStrip } from "@/components/items/item-tile";
import {
	ItemPicker,
	ItemPickerDialog,
	type ItemPickerProps,
} from "@/components/items/picker/item-picker";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";

import { addAll, copiesOf, togglePick } from "./pick-limit";
import { priceLine } from "./stake-price";

/** Every stake list starts with this key. */
export const STAKE_ITEMS_KEY = ["stake-items"] as const;

/**
 * Refresh the stake lists and the inventory after items went into a game or
 * came back from one.
 */
export function useInvalidateStakeItems() {
	const queryClient = useQueryClient();
	return () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: STAKE_ITEMS_KEY }),
			queryClient.invalidateQueries({ queryKey: INVENTORY_KEY }),
		]);
}

/** Why a game cannot take an item, or null when it can. */
export type StakeRule = (item: CasinoItem) => string | null;

type StakeItem = CasinoItem & { blocked: string | null; valueCents: number };

const NOTE = "Favourited items stay out of games, so they are not listed.";

function NoItems() {
	return (
		<Empty className="border">
			<EmptyHeader>
				<EmptyTitle>No items in your inventory</EmptyTitle>
				<EmptyDescription>
					Games take items straight from your inventory. {NOTE}
				</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

/** "Picked (3 / 100)", their value and the first few picked items. */
function PickedSummary({
	picked,
	maxItems,
}: {
	picked: CasinoItem[];
	maxItems?: number;
}) {
	const count = formatNumberFull(picked.length);
	const total = picked.reduce((sum, item) => sum + item.price, 0);
	return (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between gap-2 text-sm">
				<span className="font-medium">
					Picked{" "}
					<span className="font-mono text-muted-foreground tabular-nums">
						(
						{maxItems === undefined
							? count
							: `${count} / ${formatNumberFull(maxItems)}`}
						)
					</span>
				</span>
				<span className="inline-flex items-center gap-1 font-mono tabular-nums">
					<Credits cents={total} />
				</span>
			</div>
			{picked.length > 0 ? (
				<ItemStrip extraOf={priceLine} items={picked} max={12} />
			) : null}
		</div>
	);
}

/** Each copy the player can stake, marked with the game's rule. */
function markItems(
	data: CasinoStakeGroups | undefined,
	blocked: StakeRule | undefined
): StakeItem[] | undefined {
	if (!data) {
		return undefined;
	}
	return copiesOf(data.groups).map((item) => ({
		...item,
		blocked: blocked ? blocked(item) : null,
		valueCents: item.price,
	}));
}

/** Load the stake list. The server searches when asked to (bulk), or when the
 * list cannot hold every copy the player has. */
function useStakeList(blocked: StakeRule | undefined, bulk: boolean) {
	const [search, setSearch] = useState("");
	const [remote, setRemote] = useState(bulk);
	const list = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<CasinoStakeGroups>("/api/casino/stake-items/all", {
				search: search || undefined,
			}),
		queryKey: [...STAKE_ITEMS_KEY, "all", search],
	});
	const items = useMemo(
		() => markItems(list.data, blocked),
		[list.data, blocked]
	);
	if (items && !remote && (list.data?.total ?? 0) > items.length) {
		setRemote(true);
	}
	return { items, list, onSearch: remote ? setSearch : undefined, search };
}

function isFull(count: number, maxItems: number | undefined) {
	return maxItems !== undefined && count >= maxItems;
}

function maxLabel(maxItems: number | undefined) {
	return maxItems === undefined ? "" : formatNumberFull(maxItems);
}

/** Picking within the game's item limit, with a hint when the limit stops it. */
function usePicks(
	picked: CasinoItem[],
	onChange: Dispatch<SetStateAction<CasinoItem[]>>,
	maxItems: number | undefined
) {
	const [hint, setHint] = useState("");
	const ids = useMemo(() => picked.map((item) => item.id), [picked]);
	const pickedSet = useMemo(() => new Set(ids), [ids]);
	const max = maxLabel(maxItems);
	const toggle = (item: StakeItem) => {
		if (isFull(picked.length, maxItems) && !pickedSet.has(item.id)) {
			setHint(`At most ${max} items. Take one out to pick another.`);
			return;
		}
		setHint("");
		onChange((now) => togglePick(now, item, maxItems));
	};
	const addFound = (fresh: readonly StakeItem[]) => {
		const room =
			maxItems === undefined ? fresh.length : maxItems - picked.length;
		setHint(
			fresh.length > room ? `Added up to the limit of ${max} items.` : ""
		);
		onChange((now) => addAll(now, fresh, maxItems));
	};
	const clear = () => {
		setHint("");
		onChange([]);
	};
	return { addFound, clear, hint, ids, pickedSet, toggle };
}

/** The listed items that are free to add. */
function freshOf(
	items: readonly StakeItem[] | undefined,
	pickedSet: Set<string>
) {
	return (items ?? []).filter(
		(item) => !(item.blocked || pickedSet.has(item.id))
	);
}

function countLine(count: number, maxItems: number | undefined) {
	const max = maxLabel(maxItems);
	const n = formatNumberFull(count);
	return max ? `${n} of ${max} picked` : `${n} picked`;
}

function emptyFor(search: string) {
	return search ? (
		<p className="text-muted-foreground">{`No item matches "${search}".`}</p>
	) : (
		<NoItems />
	);
}

function BulkButtons({
	canAdd,
	canClear,
	found,
	onAdd,
	onClear,
}: {
	canAdd: boolean;
	canClear: boolean;
	found: boolean;
	onAdd: () => void;
	onClear: () => void;
}) {
	return (
		<>
			<Button disabled={!canAdd} onClick={onAdd} size="sm" variant="outline">
				<ListChecksIcon />
				{found ? "Add all found" : "Add all"}
			</Button>
			<Button disabled={!canClear} onClick={onClear} size="sm" variant="ghost">
				Clear
			</Button>
		</>
	);
}

function StakeToolbar({
	extra,
	bulk,
}: {
	extra?: ReactNode;
	bulk?: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			{extra}
			{bulk}
		</div>
	);
}

/** On a phone: a button that opens the picker as a bottom drawer. */
function MobilePicker({
	hasPicks,
	note,
	...props
}: ItemPickerProps<StakeItem> & {
	footer: ReactNode;
	hasPicks: boolean;
	note: string;
}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button
				className="w-full"
				onClick={() => setOpen(true)}
				variant="secondary"
			>
				{hasPicks ? "Change items" : "Choose items"}
			</Button>
			<ItemPickerDialog
				{...props}
				description={note}
				onOpenChange={setOpen}
				open={open}
				title="Pick items"
			/>
		</>
	);
}

interface PickProps {
	/** "Add all" and "Clear", for a game that takes many items (giveaways). */
	bulk?: boolean;
	/** The game's own controls over the list (a random pick by value). */
	extra?: ReactNode;
	maxItems?: number;
	onChange: Dispatch<SetStateAction<CasinoItem[]>>;
	picked: CasinoItem[];
}

/** Where the items come from, and what the list says about them. */
type PickSource = Pick<
	ItemPickerProps<StakeItem>,
	"empty" | "error" | "items" | "loading" | "onRetry" | "onSearch"
> & { note: string; search?: string };

function PickFrom({
	bulk = false,
	extra,
	maxItems,
	note,
	onChange,
	picked,
	search = "",
	...source
}: PickProps & PickSource) {
	const mobile = useIsMobile();
	const { items } = source;
	const picks = usePicks(picked, onChange, maxItems);
	const fresh = freshOf(items, picks.pickedSet);
	const buttons = bulk ? (
		<BulkButtons
			canAdd={fresh.length > 0 && !isFull(picked.length, maxItems)}
			canClear={picked.length > 0}
			found={search !== ""}
			onAdd={() => picks.addFound(fresh)}
			onClear={picks.clear}
		/>
	) : undefined;
	const common: ItemPickerProps<StakeItem> = {
		...source,
		defaultSort: "value-desc",
		meta: (item) => <Credits cents={item.price} />,
		onToggle: picks.toggle,
		picked: picks.ids,
		toolbar:
			extra || buttons ? (
				<StakeToolbar bulk={buttons} extra={extra} />
			) : undefined,
	};
	return (
		<div className="space-y-3">
			<PickedSummary maxItems={maxItems} picked={picked} />
			{mobile ? (
				<MobilePicker
					{...common}
					footer={picks.hint || countLine(picked.length, maxItems)}
					hasPicks={picked.length > 0}
					note={note}
				/>
			) : (
				<ItemPicker
					{...common}
					className="h-[min(28rem,55dvh)] rounded-2xl bg-tint/50 p-3"
				/>
			)}
			<p
				aria-live="polite"
				className={cn(
					"min-h-4 text-xs",
					picks.hint ? "text-warning" : "text-muted-foreground"
				)}
				role="status"
			>
				{picks.hint || note}
			</p>
		</div>
	);
}

/**
 * Pick items from the player's inventory for a game. The parent holds the
 * picked items, so they stay picked while a search shows others.
 */
export function StakePicker({
	blocked,
	...props
}: PickProps & {
	/** The game's own rule (keep it stable: useCallback or module level). */
	blocked?: StakeRule;
}) {
	const { items, list, onSearch, search } = useStakeList(
		blocked,
		props.bulk ?? false
	);
	return (
		<PickFrom
			{...props}
			empty={emptyFor(search)}
			error={list.error}
			items={items}
			loading={list.isPending}
			note={NOTE}
			onRetry={() => list.refetch()}
			onSearch={onSearch}
			search={search}
		/>
	);
}

/** The same picker over items the page already has: a guild's prize pool. */
export function PoolPicker({
	items,
	...props
}: PickProps & { items: readonly CasinoItem[] }) {
	const listed = useMemo(
		() =>
			items.map((item) => ({ ...item, blocked: null, valueCents: item.price })),
		[items]
	);
	return (
		<PickFrom
			{...props}
			items={listed}
			note="These are the items in your guild's prize pool."
		/>
	);
}
