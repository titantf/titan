"use client";

import { isBountyHeadType } from "@hype/contracts/bounty-head-item";
import { isPetType } from "@hype/contracts/pets";
import { isBrokenWear } from "@hype/contracts/weapon-wear";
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
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { HeartIcon, HeartOffIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { HeadFacts } from "@/components/bounty-heads/head-facts";
import { ChemistryInventoryLink } from "@/components/chemistry/inventory-link";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { HoldButton } from "@/components/core/micro/hold-button";
import { Credits } from "@/components/core/num";
import {
	type RevealOptions,
	useBrandReveal,
} from "@/components/items/brand-cards/brand-card-reveal";
import { UseNotes } from "@/components/items/fail-chance";
import { inspectKind } from "@/components/items/inspect/inspect-kind";
import { ItemInspectButton } from "@/components/items/inspect/item-inspect-button";
import { ItemDetailsBlock, WeaponStats } from "@/components/items/item-details";
import { OwnershipLine } from "@/components/items/ownership-line";
import { ItemPlaceLinks } from "@/components/items/places/item-place-links";
import { asKnown } from "@/components/items/present";
import {
	bringIntoView,
	WindowItemPreview,
} from "@/components/items/preview/lazy-item-preview";
import {
	CopyCommandButton,
	PreviewToggle,
} from "@/components/items/preview/preview-actions";
import { previewDescription } from "@/components/items/preview/preview-data";
import { fromItemDef } from "@/components/items/preview/preview-from";
import { SoundPackNote } from "@/components/items/preview/sound-pack-note";
import { useItemPreview } from "@/components/items/preview/use-item-preview";
import { ShareInventoryButton } from "@/components/items/share/share-inventory";
import { UnusualEffectLine } from "@/components/items/unusual-look";
import { PetFacts } from "@/components/pets/pet-facts";
import { StylePicker } from "@/components/styles/style-picker";
import { isToolItem, ToolPanels } from "@/components/tool-items/tool-panels";
import { useFlags } from "@/hooks/use-flags";
import { useNow } from "@/hooks/use-now";
import { useT } from "@/i18n/provider";
import { qualityTextColor } from "@/lib/name-color";
import { toast } from "@/lib/toast";
import { ArtPieceLink } from "./art/art-piece-link";
import { CAPSULE_TICK_MS, OpensIn } from "./capsule-countdown";
import { isSealedCopy } from "./capsule-time";
import { OpenManyPanel } from "./chest-kinds";
import { previewCommand } from "./constants";
import { EquipAction } from "./equip-action";
import { EquipPanel } from "./equip-panel";
import { GiftWrapPanel } from "./gift-wrap";
import { useActionError, useInvalidateWithout } from "./hooks";
import { InspectBadges } from "./inspect-badges";
import { InspectPending } from "./inspect-pending";
import { InspectPicture } from "./inspect-picture";
import { type ActionKind, runAction } from "./item-action";
import { ItemFullName } from "./item-full-name";
import { ItemEffectPanel, useOwnedItemText } from "./item-text-editor";
import { ListOnMarket } from "./list-on-market";
import { medalInspect } from "./medal-inspect-lazy";
import { isOldList } from "./old-list";
import { PresentBody } from "./present-body";
import { PrimaryAction } from "./primary-action";
import { redeemReveal } from "./redeem-reveal";
import { SiteLookButton } from "./site-look-link";
import type { InspectResult, InventoryRow } from "./types";
import { CraftPanels } from "./upgrade-panel";
import { useCloseShown } from "./use-close-shown";
import { useFavourite } from "./use-favourite";
import { useInspect } from "./use-inspect";
import { useKindOpening } from "./use-kind-opening";
import { ITEM_TITLE, type PresentControls, usePresent } from "./use-present";

/**
 * The buttons sit side by side and wrap, on phones too: one below the other
 * (the footer's own phone layout) they covered most of the window (#1473).
 * They stay in view while a long window scrolls, as in a phone's drawer.
 * -bottom-4: sticky counts from inside the window's padding. In the window's
 * own colour: they cannot reach under its scrollbar, where that one shows.
 */
const ACTION_ROWS =
	"flex-row flex-wrap justify-start gap-2 sm:justify-start md:sticky md:-bottom-4 md:z-10 md:bg-popover";

type Actions = NonNullable<InspectResult["actions"]>;

/** Opening the chest in the window, or several of its kind. */
type ChestActions = Pick<ReturnType<typeof useKindOpening>, "busy" | "open">;

/** load_inventory_item.php: inspect modal with owner actions. */
export function InspectDialog({
	id,
	onDismiss,
	onOpenChange,
}: {
	id: string | null;
	/**
	 * The player closed it: Escape, the X, a click beside it. Without it that is
	 * `onOpenChange` too, as when the item was used or a link in it leads on.
	 */
	onDismiss?: () => void;
	onOpenChange: (open: boolean) => void;
}) {
	// The item stays in the window while that closes.
	const [last, setLast] = useState(id);
	if (id && id !== last) {
		setLast(id);
	}
	const { data, error, refetch } = useInspect(id ?? last, id !== null);
	const close = () => onOpenChange(false);
	const closeShown = useCloseShown(id, close);
	// Both live here, not in the dialog body, so they outlast it closing.
	const brandReveal = useBrandReveal();
	const chests = useKindOpening(close);

	return (
		<>
			{brandReveal.layer}
			{chests.layer}
			<Dialog
				onOpenChange={(open) => (open ? null : (onDismiss ?? close)())}
				open={Boolean(id)}
			>
				<DialogContent className="sm:max-w-lg">
					{data && !isOldList(error) ? (
						<InspectBody
							actions={data.actions}
							chests={chests}
							details={data.details}
							item={asKnown(data.item)}
							key={data.item.id}
							onDone={() => closeShown(id)}
							onRedeemed={brandReveal.reveal}
							owner={data.owner}
							ownership={data.ownership}
						/>
					) : (
						<InspectPending error={error} onRetry={() => refetch()} />
					)}
				</DialogContent>
			</Dialog>
		</>
	);
}

interface InspectBodyProps {
	actions: InspectResult["actions"];
	/** Opens the chest, or several of its kind. */
	chests?: ChestActions;
	/** What the copy is and what can be done with it (#1651). */
	details?: InspectResult["details"];
	item: InventoryRow;
	onDone: () => void;
	onRedeemed?: (reveal: RevealOptions) => void;
	/** Whose item it is: a medal opens with their levels. */
	owner?: InspectResult["owner"];
	/** How many of the item they have and ever had (#1666). */
	ownership?: InspectResult["ownership"];
}

/**
 * The window's content (exported for its test): the item, or the present it
 * is wrapped in. Wrapping and unwrapping turn one into the other in place.
 * A broken weapon is only looked at, as in another player's inventory: the
 * server refuses everything else (#1599).
 */
export function InspectBody(props: InspectBodyProps) {
	const { actions, item, onDone } = props;
	const present = usePresent(item.id);
	return item.wrap ? (
		<PresentBody
			item={item}
			onDone={onDone}
			owned={Boolean(actions)}
			present={present}
			wrap={item.wrap}
		/>
	) : (
		<ItemBody
			{...props}
			actions={isBrokenWear(item.wear) ? null : actions}
			present={present}
		/>
	);
}

function ItemBody({
	item,
	actions,
	chests,
	details,
	onDone,
	onRedeemed,
	owner,
	ownership,
	present,
}: InspectBodyProps & { present: PresentControls }) {
	const [equipping, setEquipping] = useState(false);
	// No opening for a player under 18.
	const { minor } = useFlags();
	// Nor for a sealed Time Capsule (#935); it can be opened as soon as its time is up.
	const sealed = isSealedCopy(item, useNow(CAPSULE_TICK_MS));
	const canOpen = !(minor || sealed) && actions?.primary === "open";
	const openable = canOpen ? chests : undefined;
	// Preview shows the item's in-game preview in place of its picture; an
	// owned blank text item previews its owner's own text.
	const [previewing, setPreviewing] = useState(false);
	const ownText = useOwnedItemText(item, Boolean(actions));
	const preview = useItemPreview(
		fromItemDef({ ...item, function: ownText.fn })
	);
	const description = previewDescription(preview.item);
	const shown = previewing && preview.kind !== "none";
	const previewToggle =
		preview.kind === "none" ? null : (
			<PreviewToggle onToggle={() => setPreviewing((on) => !on)} open={shown} />
		);
	const inspectButton =
		medalInspect(item, owner, onDone) ??
		(inspectKind(preview.item, details?.weapon) ? (
			<ItemInspectButton item={preview.item} onOpen={onDone} place="window" />
		) : null);
	return (
		<>
			<DialogHeader>
				<DialogTitle
					className="outline-none md:pr-8"
					style={{ color: qualityTextColor(item.quality) }}
					{...ITEM_TITLE}
				>
					<ItemFullName item={item} />
				</DialogTitle>
				<UnusualEffectLine unusual={item.unusual} />
				<DialogDescription className="flex flex-wrap gap-1.5">
					<InspectBadges item={item} />
				</DialogDescription>
			</DialogHeader>
			<WeaponStats place="window" weapon={details?.weapon} />
			{shown ? (
				<WindowItemPreview item={preview.item} />
			) : (
				<InspectPicture item={item} />
			)}
			<OwnershipLine ownership={ownership} />
			{item.opensAt ? <OpensIn opensAt={item.opensAt} /> : null}
			<ItemDetailsBlock details={details} place="window" wear={item.wear} />
			{item.head ? <HeadFacts head={item.head} /> : null}
			{item.pet ? <PetFacts pet={item.pet} /> : null}
			{description ? (
				<p className="whitespace-pre-line text-muted-foreground text-sm">
					{description}
				</p>
			) : null}
			<SoundPackNote item={preview.item} />
			<UseNotes item={item} />
			<ItemPlaceLinks
				copy={item.id}
				itemId={item.itemId}
				name={item.name}
				onDone={onDone}
				place="window"
				quality={item.quality}
				serial={item.serial}
			/>
			<ShareInventoryButton item={item} />
			{actions ? <ChemistryInventoryLink item={item} onDone={onDone} /> : null}
			{actions ? <CraftPanels item={item} /> : null}
			{actions ? <ArtPieceLink item={item} /> : null}
			<ItemEffectPanel item={item} owned={Boolean(actions)} />
			<ToolPanels actions={actions} item={item} onDone={onDone} />
			<StylePicker item={item} owned={Boolean(actions)} />
			{actions ? (
				<GiftWrapPanel item={item} onDone={onDone} present={present} />
			) : null}
			{actions && equipping ? (
				<div className="shrink-0 scroll-mb-28" ref={bringIntoView}>
					<EquipPanel
						copy={item}
						framed
						onDone={onDone}
						slots={actions.equipSlots}
					/>
				</div>
			) : null}
			{openable ? (
				<OpenManyPanel
					busy={openable.busy}
					itemId={item.itemId}
					onOpen={(count) => openable.open(item, count)}
				/>
			) : null}
			{actions ? (
				<ActionBar
					actions={actions}
					chests={openable}
					equipping={equipping}
					inspectButton={inspectButton}
					item={item}
					onDone={onDone}
					onEquipping={setEquipping}
					onHold={Boolean(details?.hold)}
					onRedeemed={onRedeemed}
					previewToggle={previewToggle}
				/>
			) : (
				<LookButtons inspect={inspectButton} preview={previewToggle} />
			)}
		</>
	);
}

/** What anybody can do with another player's item: look at it. */
function LookButtons({
	inspect,
	preview,
}: {
	inspect: ReactNode;
	preview: ReactNode;
}) {
	return inspect || preview ? (
		<DialogFooter className={ACTION_ROWS}>
			{inspect}
			{preview}
		</DialogFooter>
	) : null;
}

function ActionBar({
	item,
	actions,
	chests,
	equipping,
	inspectButton,
	onDone,
	onEquipping,
	onHold,
	onRedeemed,
	previewToggle,
}: {
	item: InventoryRow;
	actions: Actions;
	chests?: ChestActions;
	equipping: boolean;
	/** Inspect, on a medal and an item in 3D. */
	inspectButton: ReactNode;
	onDone: () => void;
	/** Shows or hides the choice of loadout and slot. */
	onEquipping: (show: boolean) => void;
	/** The copy cannot leave its owner yet (#483). */
	onHold: boolean;
	onRedeemed?: (reveal: RevealOptions) => void;
	/** The Preview button, when the item gets a preview. */
	previewToggle: ReactNode;
}) {
	const t = useT();
	const invalidate = useInvalidateWithout();
	const favourite = useFavourite();
	const [confirmDelete, setConfirmDelete] = useState(false);
	const action = useMutation({
		mutationFn: (kind: ActionKind) =>
			runAction(kind, item, t, actions.sellPrice),
		onError: useActionError(),
		onSuccess: ({ credits, message }, kind) => {
			const reveal = kind === "use" ? redeemReveal(item, message) : null;
			if (reveal && onRedeemed) {
				onRedeemed(reveal);
			} else {
				toast.success(
					message,
					credits ? { icon: creditsToastIcon } : undefined
				);
			}
			onDone();
			// The window still shows the item while it closes (#2199).
			invalidate(item.id);
		},
	});
	const protectedItem = item.favourite;
	// A trophy (#52): nothing sells it, so it has no selling buttons at all.
	const trophy = isBountyHeadType(item.type);

	return (
		<DialogFooter className={ACTION_ROWS}>
			{inspectButton}
			{protectedItem || trophy ? null : (
				<>
					{/* Selling to the shop is instant and final: hold to confirm. */}
					{actions.sellable ? (
						<HoldButton
							busy={action.isPending}
							disabled={action.isPending}
							onConfirm={() => action.mutate("sell")}
							size="sm"
							variant="outline"
						>
							Hold to sell for <Credits cents={actions.sellPrice} /> (60%)
						</HoldButton>
					) : (
						<Button disabled size="sm" variant="outline">
							{t("Cannot be sold to the shop")}
						</Button>
					)}
					<ListOnMarket
						actions={actions}
						id={item.id}
						onDone={onDone}
						onHold={onHold}
					/>
				</>
			)}
			<PrimaryAction
				onOpenChest={chests && (() => chests.open(item, 1))}
				pending={action.isPending || Boolean(chests?.busy)}
				// A Paint Can or Title Resizer is used from its card above.
				primary={isToolItem(item) ? null : actions.primary}
				run={(kind) => action.mutate(kind)}
			/>
			{/* One of several pets of a kind is put on from its own card. */}
			{actions.equipSlots.length && !isPetType(item.type) ? (
				<EquipAction
					choosing={equipping}
					copy={item}
					onChoose={onEquipping}
					onDone={onDone}
					slots={actions.equipSlots}
				/>
			) : null}
			<SiteLookButton item={item} />
			{previewToggle}
			{actions.preview ? (
				<CopyCommandButton command={previewCommand(item)} />
			) : null}
			<Button
				disabled={action.isPending}
				onClick={() => favourite(item)}
				size="icon-sm"
				title={item.favourite ? t("Unfavourite item") : t("Favourite item")}
				variant="ghost"
			>
				{item.favourite ? <HeartOffIcon /> : <HeartIcon />}
			</Button>
			{protectedItem || actions.keepsake ? null : (
				<Button
					busy={action.isPending}
					onClick={() => setConfirmDelete(true)}
					size="icon-sm"
					title={t("Delete item")}
					variant="destructive"
				>
					<Trash2Icon />
				</Button>
			)}
			<AlertDialog onOpenChange={setConfirmDelete} open={confirmDelete}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>{t("Delete this item?")}</AlertDialogTitle>
						<AlertDialogDescription>
							<ItemFullName item={item} /> will be permanently removed from your
							inventory.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								setConfirmDelete(false);
								action.mutate("delete");
							}}
							variant="destructive"
						>
							{t("Delete")}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</DialogFooter>
	);
}
