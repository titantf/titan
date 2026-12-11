"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
	EyeIcon,
	HeartIcon,
	HeartOffIcon,
	PackageOpenIcon,
	ShirtIcon,
	StoreIcon,
	Trash2Icon,
	WandIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { ChemistryInventoryLink } from "@/components/chemistry/inventory-link";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { CreditsIcon } from "@/components/core/currency-icon";
import { HoldButton } from "@/components/core/micro/hold-button";
import { itemFrame } from "@/components/items/item-image";
import {
	itemKindLabel,
	TypeExplanation,
} from "@/components/items/item-type-info";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";
import { previewCommand, qualityColor } from "./constants";
import { EquipPanel } from "./equip-panel";
import {
	copyToClipboard,
	INVENTORY_KEY,
	toastError,
	useInvalidateInventory,
} from "./hooks";
import { ItemEffectPanel } from "./item-text-editor";
import { ItemImage } from "./item-tile";
import type { ChestResult, InspectResult, InventoryRow } from "./types";

type ActionKind = "sell" | "delete" | "use" | "open" | "favourite";
type Actions = NonNullable<InspectResult["actions"]>;

/** Run an owner action and return the toast message. */
async function runAction(
	kind: ActionKind,
	item: InventoryRow
): Promise<{ message: string; chest?: ChestResult; credits?: boolean }> {
	const name = `${item.quality} ${plainText(item.name)}`;
	const base = `/api/inventory/items/${item.id}`;
	if (kind === "sell") {
		const { payout } = await api.post<{ payout: number }>(`${base}/sell`);
		return {
			credits: true,
			message: `${name} was successfully sold for ${formatCredits(payout)}.`,
		};
	}
	if (kind === "delete") {
		await api.delete(base);
		return { message: `${name} was deleted.` };
	}
	if (kind === "use") {
		const { message } = await api.post<{ message: string }>(`${base}/use`);
		return { message };
	}
	if (kind === "open") {
		const { results } = await api.post<{ results: ChestResult[] }>(
			"/api/inventory/chests/open",
			{ ids: [item.id] }
		);
		const [chest] = results;
		return {
			chest,
			message: chest
				? `You unboxed ${chest.item.quality} ${plainText(chest.item.name)}!`
				: "Chest opened.",
		};
	}
	await api.post(`${base}/favourite`, { favourite: !item.favourite });
	return { message: item.favourite ? "Unfavourited" : "Favourited" };
}

/** load_inventory_item.php: inspect modal with owner actions. */
export function InspectDialog({
	id,
	onOpenChange,
	onChestOpened,
}: {
	id: string | null;
	onOpenChange: (open: boolean) => void;
	onChestOpened?: (result: ChestResult) => void;
}) {
	const query = useQuery({
		enabled: Boolean(id),
		queryFn: () => api.get<InspectResult>(`/api/inventory/items/${id}`),
		queryKey: [...INVENTORY_KEY, "item", id],
	});
	const { data } = query;
	const close = () => onOpenChange(false);

	return (
		<Dialog onOpenChange={(open) => (open ? null : close())} open={Boolean(id)}>
			<DialogContent className="sm:max-w-lg">
				{data ? (
					<InspectBody
						actions={data.actions}
						item={data.item}
						onChestOpened={onChestOpened}
						onDone={close}
					/>
				) : (
					<div className="space-y-3">
						<DialogTitle className="sr-only">Loading item</DialogTitle>
						<Skeleton className="h-6 w-2/3" />
						<Skeleton className="mx-auto size-40" />
						<Skeleton className="h-4 w-full" />
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}

function InspectBody({
	item,
	actions,
	onDone,
	onChestOpened,
}: {
	item: InventoryRow;
	actions: InspectResult["actions"];
	onDone: () => void;
	onChestOpened?: (result: ChestResult) => void;
}) {
	const [equipping, setEquipping] = useState(false);
	return (
		<>
			<DialogHeader>
				<DialogTitle style={{ color: qualityColor(item.quality) }}>
					{item.quality} <ColouredText text={item.name} />
				</DialogTitle>
				<DialogDescription className="flex flex-wrap gap-1.5">
					<Badge variant="outline">{itemKindLabel(item)}</Badge>
					{item.limited ? <Badge>Limited</Badge> : null}
					{item.favourite ? <Badge variant="secondary">Favourite</Badge> : null}
				</DialogDescription>
			</DialogHeader>
			<div
				className="item-frame mx-auto flex size-40 items-center justify-center p-3"
				{...itemFrame(item.quality)}
			>
				<ItemImage alt={plainText(item.name)} item={item} src={item.image} />
			</div>
			{item.description ? (
				<p className="text-muted-foreground text-sm whitespace-pre-line">
					{item.description}
				</p>
			) : null}
			<TypeExplanation text={item.typeExplanation} />
			{actions ? <ChemistryInventoryLink item={item} /> : null}
			<ItemEffectPanel item={item} owned={Boolean(actions)} />
			{actions && equipping ? (
				<EquipPanel
					itemId={item.id}
					onDone={onDone}
					slots={actions.equipSlots}
				/>
			) : null}
			{actions ? (
				<ActionBar
					actions={actions}
					equipping={equipping}
					item={item}
					onChestOpened={onChestOpened}
					onDone={onDone}
					onToggleEquip={() => setEquipping((v) => !v)}
				/>
			) : null}
		</>
	);
}

function PrimaryAction({
	primary,
	pending,
	run,
}: {
	primary: Actions["primary"];
	pending: boolean;
	run: (kind: ActionKind) => void;
}) {
	if (primary === "open") {
		return (
			<Button disabled={pending} onClick={() => run("open")} size="sm">
				<PackageOpenIcon />
				Open chest
			</Button>
		);
	}
	if (primary === "use") {
		return (
			<Button disabled={pending} onClick={() => run("use")} size="sm">
				<WandIcon />
				Use item
			</Button>
		);
	}
	if (primary === "in-game") {
		return (
			<Button disabled size="sm" variant="secondary">
				Only usable in-game
			</Button>
		);
	}
	return null;
}

function ActionBar({
	item,
	actions,
	equipping,
	onToggleEquip,
	onDone,
	onChestOpened,
}: {
	item: InventoryRow;
	actions: Actions;
	equipping: boolean;
	onToggleEquip: () => void;
	onDone: () => void;
	onChestOpened?: (result: ChestResult) => void;
}) {
	const invalidate = useInvalidateInventory();
	const [confirmDelete, setConfirmDelete] = useState(false);
	const action = useMutation({
		mutationFn: (kind: ActionKind) => runAction(kind, item),
		onError: toastError,
		onSuccess: async ({ chest, credits, message }) => {
			toast.success(message, credits ? { icon: creditsToastIcon } : undefined);
			if (chest) {
				onChestOpened?.(chest);
			}
			await invalidate();
			onDone();
		},
	});
	const protectedItem = item.favourite;

	return (
		<DialogFooter className="flex-wrap gap-2 sm:justify-start">
			{protectedItem ? null : (
				<>
					{/* Selling to the shop is instant and final: hold to confirm. */}
					{actions.sellable ? (
						<HoldButton
							disabled={action.isPending}
							onConfirm={() => action.mutate("sell")}
							size="sm"
							variant="outline"
						>
							Hold to sell for <CreditsIcon className="size-3.5 scale-100" />
							{formatCredits(actions.sellPrice)} (60%)
						</HoldButton>
					) : (
						<Button disabled size="sm" variant="outline">
							Cannot be sold to the shop
						</Button>
					)}
					<Button
						render={<Link href={`/market?sell=${item.id}` as Route} />}
						size="sm"
						variant="outline"
					>
						<StoreIcon />
						List on Marketplace
					</Button>
				</>
			)}
			<PrimaryAction
				pending={action.isPending}
				primary={actions.primary}
				run={(kind) => action.mutate(kind)}
			/>
			{actions.equipSlots.length ? (
				<Button
					onClick={onToggleEquip}
					size="sm"
					variant={equipping ? "secondary" : "outline"}
				>
					<ShirtIcon />
					Equip
				</Button>
			) : null}
			<Button
				disabled={!actions.preview}
				onClick={() => copyToClipboard(previewCommand(item), "Preview command")}
				size="icon-sm"
				title={
					actions.preview
						? "Preview in-game (paste in any server chat)"
						: "No previews"
				}
				variant="ghost"
			>
				<EyeIcon />
			</Button>
			<Button
				disabled={action.isPending}
				onClick={() => action.mutate("favourite")}
				size="icon-sm"
				title={item.favourite ? "Unfavourite item" : "Favourite item"}
				variant="ghost"
			>
				{item.favourite ? <HeartOffIcon /> : <HeartIcon />}
			</Button>
			{protectedItem ? null : (
				<Button
					disabled={action.isPending}
					onClick={() => setConfirmDelete(true)}
					size="icon-sm"
					title="Delete item"
					variant="destructive"
				>
					<Trash2Icon />
				</Button>
			)}
			<AlertDialog onOpenChange={setConfirmDelete} open={confirmDelete}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Delete this item?</AlertDialogTitle>
						<AlertDialogDescription>
							{item.quality} <ColouredText text={item.name} /> will be
							permanently removed from your inventory.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								setConfirmDelete(false);
								action.mutate("delete");
							}}
							variant="destructive"
						>
							Delete
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</DialogFooter>
	);
}
