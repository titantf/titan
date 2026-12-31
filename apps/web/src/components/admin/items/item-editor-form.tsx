"use client";

import type { StaffItemValues } from "@hype/contracts/staff-item-registry";
import type {
	StaffItemChange,
	StaffItemDetail,
	StaffItemDraft,
	StaffItemSaveResult,
	StaffItemsMeta,
} from "@hype/contracts/staff-items";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { STAFF_QUEUES_KEY } from "@/components/admin/admin-sidebar";
import { WORKSHOP_REVIEWS_KEY } from "@/components/admin/workshop-reviews/review-bits";
import { workshopReviewHref } from "@/components/admin/workshop-reviews/workshop-reviews-nav";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { toast } from "@/lib/toast";

import {
	FunctionGroup,
	type GroupProps,
	IdentityGroup,
	LooksGroup,
} from "./editor-groups";
import { ShopGroup, SlotGroup, TradingGroup } from "./editor-shop-groups";
import { FactsPanel, HistoryPanel } from "./facts-panel";
import { copiesOf, RevertDialog } from "./item-actions";
import { DraftNotes, EditorHeader } from "./item-editor-header";
import { ItemPreviewPanel } from "./item-preview-panel";
import { ITEMS_KEY, itemKey } from "./items-api";
import { cleanItemName } from "./items-format";
import { itemHref } from "./items-table";
import { ReviewDialog } from "./lazy-review-dialog";
import type { ReviewCopies } from "./review-dialog";
import { SaveBar } from "./save-bar";
import { type ItemForm, useItemForm } from "./use-item-form";
import { type ReviewState, useItemSave } from "./use-item-save";
import { useUnsavedGuard } from "./use-unsaved-guard";

/** Why the form cannot be saved as it is, or null. */
export function saveProblem(
	values: Pick<StaffItemValues, "name">,
	draft: Pick<StaffItemDraft, "submission"> | null
): string | null {
	if (draft?.submission.usedByItemId) {
		return "An item was already made from this submission.";
	}
	if (values.name.trim() === "") {
		return "Give the item a name.";
	}
	return null;
}

const isProposal = (draft: StaffItemDraft | null) =>
	draft?.submission.result === "pending";

const createLabel = (draft: StaffItemDraft | null) =>
	isProposal(draft) ? "Put to the vote" : "Create item";

/** The preview beside the form, and for a saved item its facts and history. */
function EditorAside({
	form,
	detail,
	onRevert,
}: {
	form: ItemForm;
	detail: StaffItemDetail | null;
	onRevert: ((change: StaffItemChange) => void) | undefined;
}) {
	return (
		<aside aria-label="Preview and facts" className="min-w-0 space-y-5">
			<ItemPreviewPanel
				kind={form.kind}
				retired={detail?.item.state === "retired"}
				values={form.values}
			/>
			{detail ? <FactsPanel facts={detail.facts} /> : null}
			{detail ? (
				<HistoryPanel history={detail.history} onRevert={onRevert} />
			) : null}
		</aside>
	);
}

/** The review step of one save attempt. */
function SaveReview({
	form,
	copies,
	draft,
	review,
	saver,
}: {
	form: ItemForm;
	copies: ReviewCopies | null;
	draft: StaffItemDraft | null;
	review: ReviewState;
	saver: ReturnType<typeof useItemSave>;
}) {
	const creating = copies === null;
	const proposal = isProposal(draft);
	const createTitle = proposal
		? "Put this item to the vote?"
		: "Create this item?";
	return (
		<ReviewDialog
			busy={saver.busy}
			changes={form.changes}
			confirmLabel={creating ? createLabel(draft) : "Save changes"}
			copies={copies}
			creating={creating}
			needsFreeConfirm={review.forced.free || form.needsFreeConfirm}
			needsOwnedConfirm={
				review.forced.owned || (form.touchesOwned && (copies?.copies ?? 0) > 0)
			}
			needsReason={form.needsReason}
			notice={review.notice}
			onClose={saver.closeReview}
			onConfirm={saver.confirm}
			proposal={proposal}
			title={creating ? createTitle : "Save these changes?"}
		/>
	);
}

/** "Leave without saving?" when a link or Back would drop unsaved changes. */
function LeaveDialog({
	creating,
	guard,
}: {
	creating: boolean;
	guard: ReturnType<typeof useUnsavedGuard>;
}) {
	return (
		<ConfirmDialog
			confirmLabel="Leave without saving"
			description={
				creating
					? "The new item is not saved. What you filled in is lost."
					: "Your changes to this item are not saved and are lost."
			}
			destructive
			onConfirm={guard.leave}
			onOpenChange={(open) => (open ? undefined : guard.stay())}
			open={guard.pending !== null}
			title="Leave without saving?"
		/>
	);
}

/**
 * The Item Editor once its data is loaded. `detail`: the item being edited
 * (null for a new item). `draft`: the workshop submission a new item starts
 * from. Admins change the presentation fields only (the groups lock the
 * rest, the server refuses it anyway); the owner role changes everything.
 */
export function ItemEditorForm({
	detail,
	draft,
	meta,
	isRoot,
	initial,
}: {
	detail: StaffItemDetail | null;
	draft: StaffItemDraft | null;
	meta: StaffItemsMeta;
	isRoot: boolean;
	initial: StaffItemValues;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const id = detail?.item.id ?? null;
	const creating = id === null;
	const form = useItemForm(initial, meta, creating);
	const guard = useUnsavedGuard(form.dirty);
	const copies = detail ? copiesOf(detail.facts) : null;
	const [reverting, setReverting] = useState<StaffItemChange | null>(null);

	const onSaved = (result: StaffItemSaveResult) => {
		queryClient.invalidateQueries({ queryKey: ITEMS_KEY });
		const name = cleanItemName(result.item.values.name);
		if (creating) {
			toast.success(`Created ${name}`);
			guard.allowNext();
			router.replace(itemHref(result.item.id));
			return;
		}
		queryClient.setQueryData<StaffItemDetail>(itemKey(result.item.id), (old) =>
			old ? { ...old, item: result.item } : old
		);
		form.reset(result.item.values);
		toast.success(`Saved ${name}`);
	};
	const onProposed = (reviewId: string) => {
		for (const queryKey of [WORKSHOP_REVIEWS_KEY, STAFF_QUEUES_KEY]) {
			queryClient.invalidateQueries({ queryKey });
		}
		toast.success("Staff vote on this item now");
		guard.allowNext();
		router.replace(workshopReviewHref(reviewId));
	};
	const saver = useItemSave({
		copies,
		form,
		id,
		onProposed,
		onSaved,
		submission: draft?.submission ?? null,
	});
	const group: GroupProps = { form, isRoot, meta };
	const problem = saveProblem(form.values, draft);

	return (
		<>
			<EditorHeader
				blocked={form.dirty}
				detail={detail}
				draft={draft}
				isRoot={isRoot}
			/>
			<div className="space-y-5">
				{draft ? <DraftNotes draft={draft} /> : null}
				<div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
					<div className="min-w-0 space-y-5">
						<IdentityGroup {...group} />
						<LooksGroup {...group} />
						<FunctionGroup {...group} />
						<SlotGroup {...group} />
						<ShopGroup {...group} />
						<TradingGroup {...group} />
					</div>
					<EditorAside
						detail={detail}
						form={form}
						onRevert={isRoot && !form.dirty ? setReverting : undefined}
					/>
				</div>
				<SaveBar
					busy={saver.busy}
					changes={form.changes}
					createLabel={createLabel(draft)}
					creating={creating}
					onDiscard={() => form.reset()}
					onSave={saver.start}
					problem={problem}
				/>
			</div>
			{saver.review ? (
				<SaveReview
					copies={copies}
					draft={draft}
					form={form}
					key={saver.review.attempt}
					review={saver.review}
					saver={saver}
				/>
			) : null}
			{detail && reverting ? (
				<RevertDialog
					change={reverting}
					facts={detail.facts}
					itemId={detail.item.id}
					onClose={() => setReverting(null)}
					onDone={(item) => {
						form.reset(item.values);
						queryClient.invalidateQueries({ queryKey: ITEMS_KEY });
					}}
				/>
			) : null}
			<LeaveDialog creating={creating} guard={guard} />
		</>
	);
}
