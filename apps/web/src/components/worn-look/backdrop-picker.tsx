"use client";

// The backdrop picker of the "Worn in game" card: the player's own look on
// every backdrop they can list, a large try-on and one button to wear it. A
// dialog on a computer, a sheet of half the screen on a phone. The backdrops
// are Flair items: owned, worn and earned as in the Loadout.

import {
	type FlairItem,
	flairPriceCents,
	shownFlair,
} from "@hype/contracts/flair-catalog";
import { qualityColor } from "@hype/contracts/items";
import type { MercSpec } from "@hype/tf-stage";
import {
	BottomSheet,
	SheetBody,
	SheetFooter,
} from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { lookItemId } from "@/components/commerce/shop-filters";
import { siteShopRef } from "@/components/commerce/site-shop";
import { useItemView } from "@/components/commerce/use-item-view";
import { withCurrency } from "@/components/core/currency-amount";
import {
	listedFlairOfKind,
	lockedLabel,
	lockedReason,
} from "@/components/flair/flair-preview";
import { useMyFlair } from "@/components/flair/use-my-flair";
import { LoadingBox } from "@/components/site/skullet";
import { portraitOf } from "@/components/tf2/loadouts/portraits";
import { cutBust } from "./bust-cut";
import { WornAvatar } from "./worn-avatar";

type Team = "red" | "blu";

/** The bust is under half of the figure and fills the large try-on. */
const STILL_SCALE = 2;

const TILES = "grid grid-cols-3 gap-x-2.5 gap-y-3 md:grid-cols-5 md:gap-x-3";
const SAMPLE_TILES = Array.from({ length: 15 }, (_, i) => `tile-${i}`);

/** The player's head and shoulders on nothing, drawn once in the browser. */
function useStill(spec: MercSpec | null): string | null {
	const [still, setStill] = useState<string | null>(null);
	useEffect(() => {
		if (!spec) {
			return;
		}
		let live = true;
		portraitOf(spec, "studio", STILL_SCALE)
			.then((url) => (url ? cutBust(url) : null))
			.catch(() => null)
			.then((bust) => {
				if (live) {
					setStill(bust);
				}
			});
		return () => {
			live = false;
		};
	}, [spec]);
	return still;
}

function Tile({
	item,
	lock,
	onPick,
	picked,
	still,
	team,
	wearing,
}: {
	/** None: the team wall, which everyone has. */
	item: FlairItem | null;
	/** The goal, in a few words ("" for none); null when the player has it. */
	lock: string | null;
	onPick: () => void;
	picked: boolean;
	still: string | null;
	team: Team;
	wearing: boolean;
}) {
	const name = item?.name ?? "Team colours";
	const state = wearing ? ", wearing" : "";
	return (
		<li className="min-w-0">
			<button
				aria-label={`${name}${lock === null ? state : ", locked"}`}
				aria-pressed={picked}
				className="group/tile block w-full text-left focus-visible:outline-none"
				onClick={onPick}
				type="button"
			>
				<span
					className={cn(
						"relative block rounded-[20%] p-1 group-focus-visible/tile:ring-2 group-focus-visible/tile:ring-ring",
						picked && "ring-2 ring-foreground"
					)}
				>
					<WornAvatar
						backdrop={item?.id}
						className="block aspect-square w-full"
						figure="cut"
						shape="tile"
						size={0}
						still={still}
						team={team}
					/>
					{wearing ? (
						<span className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-foreground text-background">
							<CheckIcon aria-hidden="true" className="size-3.5" />
						</span>
					) : null}
					{lock === null ? null : (
						<span className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-black/70 text-white">
							<LockIcon aria-hidden="true" className="size-3" />
						</span>
					)}
				</span>
				<span className="mt-1 block truncate px-1 font-medium text-xs">
					{name}
				</span>
				{lock ? (
					<span className="block px-1 text-muted-foreground text-xs">
						{lock}
					</span>
				) : null}
			</button>
		</li>
	);
}

/** The picked backdrop's name, quality and where it comes from. */
function About({
	item,
	note,
}: {
	item: FlairItem | null;
	note: string | null;
}) {
	return (
		<div className="min-w-0 space-y-1">
			<p className="truncate font-display font-extrabold text-lg leading-tight">
				{item?.name ?? "Team colours"}
			</p>
			{item ? (
				<p className="flex items-center gap-1.5 font-semibold text-xs">
					<span
						aria-hidden="true"
						className="size-2 rounded-full"
						style={{ background: qualityColor(item.quality) }}
					/>
					{item.quality}
					{item.animated ? (
						<span className="font-medium text-muted-foreground">Moves</span>
					) : null}
				</p>
			) : null}
			<p className="text-muted-foreground text-sm max-md:text-xs">
				{withCurrency(note ?? item?.blurb ?? "The wall in your team's colour.")}
			</p>
		</div>
	);
}

/** The shop item a locked backdrop is sold as; null when it is not sold. */
const soldItemId = (item: FlairItem | null, locked: boolean) =>
	item && locked && flairPriceCents(item) !== null
		? lookItemId(siteShopRef("flair", item.id))
		: null;

/** Wears the backdrop tried on; says so when it is the worn one. */
function WearAction({
	busy,
	disabled,
	isWorn,
	onWear,
}: {
	busy: boolean;
	disabled: boolean;
	isWorn: boolean;
	onWear: () => void;
}) {
	return (
		<Button busy={busy} disabled={disabled || isWorn} onClick={onWear}>
			{isWorn ? <CheckIcon aria-hidden="true" /> : null}
			{isWorn ? "Wearing" : "Wear"}
		</Button>
	);
}

export function BackdropPicker({
	onOpenChange,
	onWorn,
	open,
	spec,
	team,
}: {
	onOpenChange: (open: boolean) => void;
	/** Called once the choice is saved; null took the backdrop off. */
	onWorn: (id: string | null) => void;
	open: boolean;
	/** The player's look; null while its items load. */
	spec: MercSpec | null;
	team: Team;
}) {
	const phone = useIsMobile();
	const still = useStill(spec);
	const { equip, mine } = useMyFlair();
	const shopItem = useItemView({ sheet: phone });
	// What is tried on; undefined: what they wear.
	const [trying, setTrying] = useState<string | null | undefined>();
	const close = (next: boolean) => {
		if (!next) {
			setTrying(undefined);
			shopItem.close();
		}
		onOpenChange(next);
	};

	const wearing = shownFlair(mine.data?.equipped ?? {}).backdrop ?? null;
	const picked = trying === undefined ? wearing : trying;
	const owned = new Set(mine.data?.owned);
	const listed = mine.data ? listedFlairOfKind("backdrop", owned) : [];
	const items = [
		...listed.filter((choice) => owned.has(choice.id)),
		...listed.filter((choice) => !owned.has(choice.id)),
	];
	const item = items.find((i) => i.id === picked) ?? null;
	const locked = item !== null && !owned.has(item.id);
	const wear = (id: string | null) =>
		equip.mutate(
			{ itemId: id, kind: "backdrop" },
			{
				onSuccess: () => {
					setTrying(undefined);
					onWorn(id);
				},
			}
		);

	let grid = (
		<ul aria-busy="true" className={TILES}>
			{SAMPLE_TILES.map((key) => (
				<li key={key}>
					<LoadingBox
						className="aspect-square"
						height="auto"
						radius={14}
						width="100%"
					/>
				</li>
			))}
		</ul>
	);
	if (mine.isLoadingError) {
		grid = (
			<div className="space-y-3 py-6 text-center">
				<p className="text-muted-foreground text-sm">
					Your backdrops could not be loaded.
				</p>
				<Button onClick={() => mine.refetch()} size="sm" variant="outline">
					Try again
				</Button>
			</div>
		);
	} else if (mine.data) {
		grid = (
			<ul className={TILES}>
				{[null, ...items].map((choice) => {
					const id = choice?.id ?? null;
					const has = choice === null || owned.has(choice.id);
					const goal = choice ? lockedLabel(choice) : "";
					return (
						<Tile
							item={choice}
							key={id ?? "team"}
							lock={has ? null : goal}
							onPick={() => setTrying(id)}
							picked={picked === id}
							still={still}
							team={team}
							wearing={wearing === id}
						/>
					);
				})}
			</ul>
		);
	}

	const about = (
		<About item={item} note={item && locked ? lockedReason(item) : null} />
	);
	const isWorn = picked === wearing;
	let action = (
		<WearAction
			busy={equip.isPending}
			disabled={!mine.data || locked}
			isWorn={isWorn}
			onWear={() => wear(picked)}
		/>
	);
	const soldAs = soldItemId(item, locked);
	if (soldAs !== null) {
		// Sold for credits: its shop item, bought here. Then it can be worn.
		action = <Button onClick={() => shopItem.open(soldAs)}>See and buy</Button>;
	} else if (locked) {
		action = (
			<Button disabled>
				<LockIcon aria-hidden="true" />
				Locked
			</Button>
		);
	} else if (isWorn && wearing) {
		action = (
			<Button
				busy={equip.isPending}
				onClick={() => wear(null)}
				variant="outline"
			>
				Take off
			</Button>
		);
	}

	if (phone) {
		return (
			<BottomSheet onOpenChange={close} open={open} title="Backdrop">
				<SheetBody className={cn("px-4 py-3", shopItem.opened && "hidden")}>
					{grid}
				</SheetBody>
				<SheetFooter
					className={cn(
						"flex items-center justify-between gap-3 px-4",
						shopItem.opened && "hidden"
					)}
				>
					{about}
					<div className="shrink-0">{action}</div>
				</SheetFooter>
				{shopItem.view}
			</BottomSheet>
		);
	}
	return (
		<Dialog onOpenChange={close} open={open}>
			<DialogContent
				className={cn("gap-5 p-6 sm:max-w-4xl", shopItem.contentClass)}
			>
				{shopItem.opened ? null : (
					<DialogHeader>
						<DialogTitle>Backdrop</DialogTitle>
					</DialogHeader>
				)}
				<div className="grid min-h-0 grid-cols-[13rem_minmax(0,1fr)] gap-8">
					<div className="space-y-4">
						<WornAvatar
							backdrop={picked}
							className="block aspect-square w-full"
							context="profile"
							figure="cut"
							size={0}
							still={still}
							team={team}
						/>
						{about}
						<div className="grid">{action}</div>
					</div>
					<div className="-m-1 max-h-[min(34rem,70dvh)] overflow-y-auto overscroll-contain p-1">
						{grid}
					</div>
				</div>
				{shopItem.view}
			</DialogContent>
		</Dialog>
	);
}
