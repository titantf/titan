"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import { WEAPON_KITS, type WeaponKitKind } from "@hype/contracts/weapon-kits";
import { type WeaponWear, wearShort } from "@hype/contracts/weapon-wear";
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
import { type ReactNode, useState } from "react";

import {
	useActionError,
	useInvalidateWithout,
} from "@/components/inventory/hooks";
import { ItemFullName } from "@/components/inventory/item-full-name";
import { ItemTile } from "@/components/items/item-tile";
import { ItemPicker } from "@/components/items/picker/item-picker";
import { WeaponWearLine } from "@/components/items/weapon-wear";
import { useAttemptKey } from "@/lib/attempt-keys";

import {
	type KitAnswer,
	useKitWeapons,
	type WearingWeapon,
} from "./weapon-repair-api";

/** The kit copy being used, and what happens around the window. */
export interface KitPickerProps {
	kit: InventoryRow;
	onClose: () => void;
	/** After it was used (the kit is gone). */
	onDone: () => void;
}

/**
 * The numbers are over the list, so on a phone they are out of view for a
 * weapon the player scrolled to.
 */
const showNumbers = (node: HTMLElement | null) =>
	node?.scrollIntoView({ block: "start" });

/** "53% left, level 12" under a tile, so two weapons of one name differ. */
const tileFacts = ({ level, wear }: WearingWeapon): string =>
	level ? `${wearShort(wear)}, level ${level}` : wearShort(wear);

/** The weapon with its durability, now or after the kit. */
export function WeaponLine({
	item,
	wear,
}: {
	item: InventoryRow;
	wear: WeaponWear;
}) {
	return (
		<div className="flex items-center gap-3 rounded-lg bg-tint p-3">
			<ItemTile item={{ ...item, wear }} size="sm" />
			<div className="min-w-0 flex-1 space-y-1">
				<p className="break-words font-semibold text-sm">
					<ItemFullName item={item} />
				</p>
				<WeaponWearLine className="text-xs" wear={wear} />
			</div>
		</div>
	);
}

/** What came out: the result in words, and the weapon with what it has now. */
export function KitResult({
	after,
	answer,
	before,
	title,
}: {
	after: WeaponWear;
	answer: KitAnswer;
	/** "It was Field-Tested, 212 of 400.", or nothing when nothing changed. */
	before: string | null;
	title: string;
}) {
	return (
		<div className="space-y-3" role="status">
			<p className="font-display font-extrabold text-2xl uppercase leading-none">
				{title}
			</p>
			<p className="text-sm">{answer.message}</p>
			<WeaponLine item={answer.item} wear={after} />
			{before ? (
				<p className="text-muted-foreground text-sm tabular-nums">{before}</p>
			) : null}
		</div>
	);
}

/**
 * Using a weapon kit (#1658, #1844): pick a weapon it works on, see its
 * durability and what the kit does to it, and confirm. The window then shows
 * what came out. On a phone it is the bottom drawer every dialog is.
 */
export function WeaponKitPicker<T extends KitAnswer>({
	busy,
	button,
	description,
	empty,
	icon,
	kind,
	kit,
	onClose,
	onDone,
	pick,
	preview,
	result,
	spend,
}: KitPickerProps & {
	/** The button while it works: "Repairing...". */
	busy: string;
	button: string;
	description: string;
	/** What to say when no weapon is fit for it. */
	empty: string;
	icon: ReactNode;
	kind: WeaponKitKind;
	/** The line before a weapon is picked. */
	pick: string;
	/** What the kit does to the picked weapon, under it. */
	preview: (weapon: WearingWeapon) => ReactNode;
	result: (answer: T) => ReactNode;
	spend: (
		ids: { itemId: string; toolId: string },
		idempotencyKey: string
	) => Promise<T>;
}) {
	const [search, setSearch] = useState("");
	const [target, setTarget] = useState<WearingWeapon | null>(null);
	const itemsGone = useInvalidateWithout();
	const refused = useActionError(() => setTarget(null));
	const attempt = useAttemptKey();
	const weapons = useKitWeapons(kind, search);

	const use = useMutation({
		mutationFn: (itemId: string) => {
			const ids = { itemId, toolId: kit.id };
			return spend(ids, attempt.keyFor(ids));
		},
		onError: (error) => {
			attempt.settle(error);
			return refused(error);
		},
		onSuccess: () => attempt.reset(),
	});
	const answer = use.data;
	const buttonText = use.isPending ? busy : button;

	const close = () => {
		if (use.isPending) {
			return;
		}
		onClose();
		if (answer) {
			onDone();
			itemsGone(kit.id);
		}
	};

	return (
		<Dialog onOpenChange={(open) => (open ? undefined : close())} open>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						{icon}
						{WEAPON_KITS[kind].type}
					</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				{answer ? (
					result(answer)
				) : (
					<>
						{target ? (
							<div className="space-y-3">
								<WeaponLine item={target} wear={target.wear} />
								{/* The margin is the phone drawer's pinned header. */}
								<div
									className="max-md:scroll-mt-30"
									key={target.id}
									ref={showNumbers}
								>
									{preview(target)}
								</div>
							</div>
						) : (
							<p className="text-muted-foreground text-sm" role="status">
								{pick}
							</p>
						)}
						<ItemPicker
							className="h-80"
							defaultSort="worn"
							empty={<p className="text-muted-foreground text-sm">{empty}</p>}
							error={weapons.error}
							items={weapons.data}
							loading={weapons.isPending}
							meta={tileFacts}
							onRetry={() => weapons.refetch()}
							onSearch={setSearch}
							onToggle={setTarget}
							picked={target ? [target.id] : []}
							remember={`weapon-${kind}`}
						/>
					</>
				)}
				<DialogFooter>
					{answer ? (
						<Button onClick={close}>Done</Button>
					) : (
						<>
							<Button
								disabled={use.isPending}
								onClick={close}
								variant="outline"
							>
								Cancel
							</Button>
							<Button
								busy={use.isPending}
								disabled={target === null}
								onClick={() => (target ? use.mutate(target.id) : undefined)}
							>
								{icon}
								{buttonText}
							</Button>
						</>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
