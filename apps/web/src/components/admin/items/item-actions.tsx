"use client";

import { STAFF_ITEM_FIELD_BY_KEY } from "@hype/contracts/staff-item-registry";
import type {
	StaffItemChange,
	StaffItemFacts,
	StaffItemRecord,
} from "@hype/contracts/staff-items";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArchiveIcon, ArchiveRestoreIcon, CopyIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import {
	confirmationOf,
	duplicateItem,
	ITEMS_KEY,
	restoreItem,
	retireItem,
	revertChange,
} from "./items-api";
import { cleanItemName } from "./items-format";
import { itemHref } from "./items-table";
import { ReviewDialog } from "./lazy-review-dialog";
import type { ReviewAnswer } from "./review-dialog";

/** Copies a change reaches: backpacks, copies games hold and market listings. */
export const copiesOf = (facts: StaffItemFacts) => ({
	copies: facts.ownedCopies + facts.heldCopies + facts.listed,
	players: facts.ownedPlayers,
});

/**
 * Retire or restore, and duplicate (owner role). `blocked`: the editor has
 * unsaved changes, so the actions wait.
 */
export function ItemActions({
	item,
	facts,
	blocked,
}: {
	item: StaffItemRecord;
	facts: StaffItemFacts;
	blocked: boolean;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const name = cleanItemName(item.values.name);
	const retired = item.state === "retired";
	const refresh = () => queryClient.invalidateQueries({ queryKey: ITEMS_KEY });
	const toggle = useMutation({
		mutationFn: (reason: string) =>
			retired ? restoreItem(item.id, reason) : retireItem(item.id, reason),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not change the item")),
		onSuccess: () => {
			toast.success(retired ? `Restored ${name}` : `Retired ${name}`);
			refresh();
		},
	});
	const duplicate = useMutation({
		mutationFn: () => duplicateItem(item.id),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not duplicate the item")),
		onSuccess: (copy) => {
			toast.success(
				"Copy created. It is retired and has no price until you set it up and restore it."
			);
			refresh();
			router.push(itemHref(copy.item.id));
		},
	});
	const held = copiesOf(facts);
	const stillGiven = facts.rewards.filter((r) => r.source !== "pool").length;
	return (
		<>
			<ConfirmDialog
				confirmLabel="Duplicate item"
				description={`Makes a new item named "${name} (copy)" with the same type, quality, function and trade flags. The copy has a price of 0 and is retired, so it is in no shop and no drop until you restore it.`}
				onConfirm={() => duplicate.mutate()}
				title="Duplicate this item?"
				trigger={
					<Button
						busy={duplicate.isPending}
						disabled={blocked}
						variant="secondary"
					/>
				}
			>
				<CopyIcon />
				Duplicate
			</ConfirmDialog>
			{retired ? (
				<ReasonDialog
					confirmLabel="Restore item"
					description="Puts the item back: in the shop if it has a price, and in the drops it belongs to."
					onConfirm={(reason) => toggle.mutateAsync(reason)}
					title={`Restore ${name}?`}
					trigger={
						<Button
							busy={toggle.isPending}
							disabled={blocked}
							variant="secondary"
						/>
					}
				>
					<ArchiveRestoreIcon />
					Restore
				</ReasonDialog>
			) : (
				<ReasonDialog
					confirmLabel="Retire item"
					description={`Takes the item out of the shop, the chests, the drops and the reward pickers. ${
						held.copies > 0
							? `Players keep their ${countLabel(held.copies, "copy", "copies")} and can still use, trade and sell them.`
							: "No player holds a copy."
					}${
						stillGiven > 0
							? ` ${countLabel(stillGiven, "reward table")} named under Facts still give it out until you change them.`
							: ""
					}`}
					destructive
					onConfirm={(reason) => toggle.mutateAsync(reason)}
					title={`Retire ${name}?`}
					trigger={
						<Button
							busy={toggle.isPending}
							disabled={blocked}
							variant="secondary"
						/>
					}
				>
					<ArchiveIcon />
					Retire
				</ReasonDialog>
			)}
		</>
	);
}

/**
 * Undo one change from the history (owner role): the review step with the
 * fields going back, then the same checks as any edit on the server.
 */
export function RevertDialog({
	itemId,
	change,
	facts,
	onClose,
	onDone,
}: {
	itemId: string;
	change: StaffItemChange;
	facts: StaffItemFacts;
	onClose: () => void;
	onDone: (item: StaffItemRecord) => void;
}) {
	const [notice, setNotice] = useState<string | null>(null);
	const [forced, setForced] = useState({ free: false, owned: false });
	const held = copiesOf(facts);
	const fields = change.changes.filter(
		(entry) => entry.field in STAFF_ITEM_FIELD_BY_KEY
	);
	const run = useMutation({
		mutationFn: (answer: ReviewAnswer) =>
			revertChange(itemId, change.id, {
				confirmFree: answer.confirmFree || undefined,
				confirmOwned: answer.confirmOwned || undefined,
				reason: answer.reason,
			}),
		onError: (error) => {
			const confirmation = confirmationOf(error);
			if (confirmation) {
				setForced((current) => ({
					free: current.free || confirmation.code === "ITEM_CONFIRM_FREE",
					owned: current.owned || confirmation.code === "ITEM_CONFIRM_OWNED",
				}));
			}
			setNotice(errorMessage(error, "Could not undo the change"));
		},
		onSuccess: (saved) => {
			toast.success("Change undone");
			onDone(saved.item);
			onClose();
		},
	});
	const touchesOwned = fields.some(
		(entry) => STAFF_ITEM_FIELD_BY_KEY[entry.field].ownedConfirm
	);
	return (
		<ReviewDialog
			busy={run.isPending}
			changes={fields.map((entry) => ({
				after: entry.before,
				before: entry.after,
				field: entry.field,
			}))}
			confirmLabel="Undo change"
			copies={held}
			creating={false}
			needsFreeConfirm={forced.free}
			needsOwnedConfirm={forced.owned || (touchesOwned && held.copies > 0)}
			needsReason
			notice={notice}
			onClose={onClose}
			onConfirm={(answer) => {
				setNotice(null);
				run.mutate(answer);
			}}
			title="Undo this change?"
		/>
	);
}
