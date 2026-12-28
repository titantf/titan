"use client";

// What a side of the swap card pays or gives (#1734): a button with the
// picture and the name that opens the list, under it on a wide screen and in
// a bottom drawer on a phone.

import { BottomSheet } from "@hype/ui/components/bottom-sheet";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { SheetBody } from "@hype/ui/components/sheet-parts";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { formatNumberFull } from "@/lib/format";

import { AssetIcon } from "./asset-icon";
import {
	ASSET_NAMES,
	type Asset,
	assetsOf,
	type Balances,
	isWalletAsset,
	type Pair,
	type PairKind,
	pickAsset,
	pickNote,
	type Side,
} from "./pairs";

const HOW: Record<Exclude<PairKind, "colour">, string> = {
	card: "Card checkout",
	convert: "At once, no fee",
	trade: "In a Steam trade",
};
const TITLES: Record<Side, string> = { get: "You receive", pay: "You pay" };

const TRIGGER =
	"flex h-11 shrink-0 items-center gap-2 rounded-full bg-card py-1 pr-3 pl-2 font-semibold text-sm shadow-xs outline-none transition-colors hover:bg-tint-strong focus-visible:ring-3 focus-visible:ring-ring aria-expanded:bg-tint-strong";

interface PickerProps {
	balances: Balances;
	offered: readonly Pair[];
	onPick: (pair: Pair) => void;
	pair: Pair;
	side: Side;
}

function AssetList({ balances, offered, onPick, pair, side }: PickerProps) {
	/** What choosing it means: how it is paid, or how many gems there are. */
	const about = (kind: PairKind, asset: Asset): string =>
		kind === "colour"
			? `You have ${formatNumberFull((isWalletAsset(asset) && balances[asset]) || 0)}`
			: HOW[kind];
	return (
		<ul className="space-y-0.5">
			{assetsOf(side, offered).map((asset: Asset) => {
				const next = pickAsset(pair, side, asset, offered);
				const picked = pair[side] === asset;
				return (
					<li key={asset}>
						<button
							aria-pressed={picked}
							className={cn(
								"flex w-full items-center gap-3 rounded-lg p-2.5 text-left outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring",
								picked && "bg-tint-strong"
							)}
							onClick={() => onPick(picked ? pair : next)}
							type="button"
						>
							<AssetIcon asset={asset} className="size-8" />
							<span className="min-w-0 flex-1">
								<span className="block font-semibold text-sm">
									{ASSET_NAMES[asset]}
								</span>
								<span className="block text-muted-foreground text-xs">
									{pickNote(pair, side, asset, offered) ??
										about(picked ? pair.kind : next.kind, asset)}
								</span>
							</span>
							{picked ? (
								<CheckIcon aria-hidden="true" className="size-4 shrink-0" />
							) : null}
						</button>
					</li>
				);
			})}
		</ul>
	);
}

function TriggerFace({ asset }: { asset: Asset }) {
	return (
		<>
			<AssetIcon asset={asset} className="size-7" />
			{ASSET_NAMES[asset]}
			<ChevronDownIcon
				aria-hidden="true"
				className="size-4 text-muted-foreground"
			/>
		</>
	);
}

export function AssetPicker({
	balances,
	offered,
	onPick,
	pair,
	side,
}: PickerProps) {
	const [open, setOpen] = useState(false);
	const phone = useIsMobile();
	const label = `${TITLES[side]}: ${ASSET_NAMES[pair[side]]}. Change it`;
	const list = (
		<AssetList
			balances={balances}
			offered={offered}
			onPick={(next) => {
				setOpen(false);
				onPick(next);
			}}
			pair={pair}
			side={side}
		/>
	);
	if (phone) {
		return (
			<>
				<button
					aria-expanded={open}
					aria-haspopup="dialog"
					aria-label={label}
					className={TRIGGER}
					onClick={() => setOpen(true)}
					type="button"
				>
					<TriggerFace asset={pair[side]} />
				</button>
				<BottomSheet onOpenChange={setOpen} open={open} title={TITLES[side]}>
					<SheetBody className="px-3 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]">
						{list}
					</SheetBody>
				</BottomSheet>
			</>
		);
	}
	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger aria-label={label} className={TRIGGER}>
				<TriggerFace asset={pair[side]} />
			</PopoverTrigger>
			<PopoverContent
				align="end"
				aria-label={TITLES[side]}
				className="w-72 p-1.5"
			>
				{list}
			</PopoverContent>
		</Popover>
	);
}
