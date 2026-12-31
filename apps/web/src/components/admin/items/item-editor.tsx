"use client";

import { STAFF_ITEM_DEFAULTS } from "@hype/contracts/staff-item-registry";
import { useQuery } from "@tanstack/react-query";
import { PackageXIcon } from "lucide-react";
import type { ReactNode } from "react";

import { LoadError } from "@/components/admin/kit/load-error";
import { EmptyState } from "@/components/admin/kit/surface";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { ApiError } from "@/lib/api-client";

import { ItemEditorForm } from "./item-editor-form";
import { BackToItems } from "./item-editor-header";
import {
	fetchDraft,
	fetchItem,
	fetchItemsMeta,
	itemKey,
	META_KEY,
} from "./items-api";
import { EditorSkeleton } from "./list-states";

/** The draft's own key: outside ITEMS_KEY, so a save never asks for it again (each ask is logged). */
const draftKey = (submissionId: string) =>
	["admin", "item-draft", submissionId] as const;

const isMissing = (error: unknown, code: string) =>
	error instanceof ApiError && error.code === code;

function useMeta() {
	return useQuery({
		queryFn: fetchItemsMeta,
		queryKey: META_KEY,
		staleTime: Number.POSITIVE_INFINITY,
	});
}

/** The page frame while the editor has nothing to show yet. */
function Frame({ title, children }: { title: string; children: ReactNode }) {
	return (
		<>
			<PageHeader actions={<BackToItems />} title={title} />
			{children}
		</>
	);
}

/** Edit one item: its values, facts and history. */
function EditItem({ id, isRoot }: { id: string; isRoot: boolean }) {
	const meta = useMeta();
	const detail = useQuery({
		queryFn: () => fetchItem(id),
		queryKey: itemKey(id),
		retry: (count, failure) =>
			!isMissing(failure, "ITEM_NOT_FOUND") && count < 2,
	});
	if (detail.data && meta.data) {
		return (
			<ItemEditorForm
				detail={detail.data}
				draft={null}
				initial={detail.data.item.values}
				isRoot={isRoot}
				key={detail.data.item.id}
				meta={meta.data}
			/>
		);
	}
	const error = detail.error ?? meta.error;
	if (isMissing(detail.error, "ITEM_NOT_FOUND")) {
		return (
			<Frame title="Item not found">
				<EmptyState
					hint="No item has this id. It may have been typed wrong; items are never deleted."
					icon={PackageXIcon}
					title="No such item"
				/>
			</Frame>
		);
	}
	return (
		<Frame title="Edit item">
			{error ? (
				<LoadError
					error={error}
					onRetry={() => {
						detail.refetch();
						meta.refetch();
					}}
					title="Could not load the item"
				/>
			) : (
				<EditorSkeleton />
			)}
		</Frame>
	);
}

/** A new item, empty or prefilled from a workshop submission. */
function NewItem({ submissionId }: { submissionId: string | null }) {
	const meta = useMeta();
	const draft = useQuery({
		enabled: submissionId !== null,
		gcTime: 0,
		queryFn: () => fetchDraft(submissionId ?? ""),
		queryKey: draftKey(submissionId ?? ""),
		refetchOnWindowFocus: false,
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const ready = meta.data && (submissionId === null || draft.data);
	if (ready && meta.data) {
		return (
			<ItemEditorForm
				detail={null}
				draft={draft.data ?? null}
				initial={draft.data?.values ?? STAFF_ITEM_DEFAULTS}
				isRoot
				key={submissionId ?? "new"}
				meta={meta.data}
			/>
		);
	}
	const error = (submissionId ? draft.error : null) ?? meta.error;
	return (
		<Frame title="New item">
			{error ? (
				<LoadError
					error={error}
					onRetry={() => {
						if (submissionId) {
							draft.refetch();
						}
						meta.refetch();
					}}
					title={
						submissionId
							? "Could not open the workshop submission"
							: "Could not load the editor"
					}
				/>
			) : (
				<EditorSkeleton />
			)}
		</Frame>
	);
}

/**
 * The Item Editor of /admin/items/<id> and /admin/items/new. `itemId` null
 * makes a new item (owner role only; the page checks), optionally from the
 * workshop submission `submissionId`.
 */
export function ItemEditor({
	itemId,
	isRoot,
	submissionId = null,
}: {
	itemId: string | null;
	isRoot: boolean;
	submissionId?: string | null;
}) {
	return (
		<PageContainer>
			{itemId ? (
				<EditItem id={itemId} isRoot={isRoot} />
			) : (
				<NewItem submissionId={submissionId} />
			)}
		</PageContainer>
	);
}
