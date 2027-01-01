"use client";

import type {
	StaffCategoryOrderResult,
	StaffForumCategory,
	StaffForumCategoryList,
} from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ArrowDownIcon,
	ArrowUpIcon,
	PencilIcon,
	PlusIcon,
	TagsIcon,
	Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { hexColor } from "@/components/forum/author-chip";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { changeLists, instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { fail } from "../content/parts";
import { LoadError } from "../kit/load-error";
import { EmptyState, Panel } from "../kit/surface";
import { CategoryDialog } from "./category-dialog";
import {
	type CategoryDraft,
	moved,
	nextPriority,
	toBody,
	toChanges,
} from "./category-form";
import { SAMPLE_CATEGORIES } from "./category-sample";
import { FORUM_KEY, FORUM_STAFF_API } from "./forum-shared";
import {
	CATEGORIES_KEY,
	fetchStaffCategories,
} from "./thread-categories-dialog";

/** The public category list of the forum pages (thread form, Forum tags). */
const SITE_CATEGORIES_KEY = ["forum", "categories"] as const;

/** The categories in the order of `ids`. */
const inOrder = (
	list: StaffForumCategoryList,
	ids: string[]
): StaffForumCategoryList => ({
	...list,
	items: ids
		.map((id) => list.items.find((c) => c.id === id))
		.filter((c): c is StaffForumCategory => Boolean(c)),
});

function deleteWords(category: StaffForumCategory): string {
	if (category.threadCount === 0) {
		return "No thread uses this category. It cannot be brought back.";
	}
	return `${countLabel(category.threadCount, "thread")} ${category.threadCount === 1 ? "loses" : "lose"} this category. The threads stay; the category cannot be brought back.`;
}

function CategoryRow({
	category,
	index,
	last,
	canManage,
	busy,
	onMove,
	onEdit,
	onDelete,
}: {
	category: StaffForumCategory;
	index: number;
	last: boolean;
	canManage: boolean;
	busy: boolean;
	onMove: (step: -1 | 1) => void;
	onEdit: () => void;
	onDelete: () => void;
}) {
	const described = category.description !== "No description.";
	return (
		<li className="flex items-center gap-3 px-3 py-2.5 even:bg-tint">
			<span
				aria-hidden
				className="size-4 shrink-0 rounded-full bg-muted-foreground"
				style={{ backgroundColor: hexColor(category.color) }}
			/>
			<div className="min-w-0 flex-1">
				<p className="truncate font-medium">{category.name}</p>
				<p className="line-clamp-2 break-words text-muted-foreground text-sm">
					{described ? category.description : "No description"}
				</p>
				<p className="text-muted-foreground text-xs tabular-nums sm:hidden">
					{countLabel(category.threadCount, "thread")}
				</p>
			</div>
			<span className="hidden shrink-0 text-muted-foreground text-sm tabular-nums sm:block">
				{countLabel(category.threadCount, "thread")}
			</span>
			{canManage ? (
				<div className="flex shrink-0 items-center gap-0.5">
					<Button
						aria-label={`Move ${category.name} up`}
						busy={busy}
						disabled={index === 0}
						onClick={() => onMove(-1)}
						size="icon-sm"
						variant="ghost"
					>
						<ArrowUpIcon />
					</Button>
					<Button
						aria-label={`Move ${category.name} down`}
						busy={busy}
						disabled={last}
						onClick={() => onMove(1)}
						size="icon-sm"
						variant="ghost"
					>
						<ArrowDownIcon />
					</Button>
					<Button
						aria-label={`Edit ${category.name}`}
						busy={busy}
						onClick={onEdit}
						size="icon-sm"
						variant="ghost"
					>
						<PencilIcon />
					</Button>
					<ConfirmDialog
						confirmLabel="Delete category"
						description={deleteWords(category)}
						destructive
						onConfirm={onDelete}
						title={`Delete “${category.name}”?`}
						trigger={
							<Button
								aria-label={`Delete ${category.name}`}
								busy={busy}
								size="icon-sm"
								variant="ghost"
							/>
						}
					>
						<Trash2Icon />
					</ConfirmDialog>
				</div>
			) : null}
		</li>
	);
}

/**
 * Forum categories in the order players see them, with how many threads use
 * each. Moderators read; admins add, edit, delete and reorder.
 */
export function CategoriesView({ canManage }: { canManage: boolean }) {
	const queryClient = useQueryClient();
	const [editing, setEditing] = useState<StaffForumCategory | null>(null);
	const [dialogOpen, setDialogOpen] = useState(false);
	const { data, isPending, error, refetch } = useQuery({
		queryFn: fetchStaffCategories,
		queryKey: CATEGORIES_KEY,
	});
	const items = data?.items ?? [];
	const refresh = () => {
		// Thread rows carry category names and colours too.
		queryClient.invalidateQueries({ queryKey: FORUM_KEY });
		queryClient.invalidateQueries({ queryKey: SITE_CATEGORIES_KEY });
	};

	const save = useMutation({
		mutationFn: (draft: CategoryDraft) =>
			editing
				? api.patch(
						`/api/forum/categories/${editing.id}`,
						toChanges(draft, editing)
					)
				: api.post("/api/forum/categories", toBody(draft, nextPriority(items))),
		onError: fail("Could not save the category"),
		onSuccess: () => {
			toast.success(editing ? "Category saved." : "Category added.");
			setDialogOpen(false);
			refresh();
		},
	});
	const remove = useMutation({
		mutationFn: (category: StaffForumCategory) =>
			api.delete(`/api/forum/categories/${category.id}`),
		onError: fail("Could not delete the category"),
		onSuccess: (_res, category) => {
			changeLists<StaffForumCategory>(
				queryClient,
				CATEGORIES_KEY,
				(row) => row.id === category.id,
				() => null
			);
			toast.success(`Deleted “${category.name}”.`);
			refresh();
		},
	});
	const reorder = useInstantSave<string[], StaffCategoryOrderResult>({
		failed: () => "Could not save the order",
		onSaved: () => toast.success("Order saved."),
		refresh,
		save: (ids) =>
			api.post<StaffCategoryOrderResult>(
				`${FORUM_STAFF_API}/categories/reorder`,
				{ ids }
			),
		scope: CATEGORIES_KEY,
		views: [
			instantView<StaffForumCategoryList, string[], StaffCategoryOrderResult>({
				queryKey: CATEGORIES_KEY,
				saved: (list, _ids, answer) => inOrder(list, answer.ids),
				show: inOrder,
			}),
		],
	});
	const busy = save.isPending || remove.isPending;
	const openDialog = (category: StaffForumCategory | null) => {
		setEditing(category);
		setDialogOpen(true);
	};

	return (
		<>
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
				<p className="max-w-prose text-muted-foreground text-sm">
					{canManage
						? "Players pick up to three categories for a thread. The order here is the order they see."
						: "Players pick up to three categories for a thread. Admins add, edit and reorder them."}
				</p>
				{canManage ? (
					<Button onClick={() => openDialog(null)}>
						<PlusIcon data-icon="inline-start" />
						Add category
					</Button>
				) : null}
			</div>
			{error && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the categories"
				/>
			) : (
				<QueryView
					data={data}
					empty={
						<EmptyState
							action={
								canManage ? (
									<Button onClick={() => openDialog(null)}>Add category</Button>
								) : undefined
							}
							hint={
								canManage
									? "Add the first one so players can sort their threads."
									: "An admin can add the first one."
							}
							icon={TagsIcon}
							title="No categories yet"
						/>
					}
					isEmpty={(list) => list.items.length === 0}
					label="Loading the categories"
					loading={isPending}
					sample={SAMPLE_CATEGORIES}
				>
					{(list) => (
						<Panel flush>
							<ul aria-label="Forum categories">
								{list.items.map((category, index) => (
									<CategoryRow
										busy={busy}
										canManage={canManage}
										category={category}
										index={index}
										key={category.id}
										last={index === list.items.length - 1}
										onDelete={() => remove.mutate(category)}
										onEdit={() => openDialog(category)}
										onMove={(step) =>
											reorder.mutate(
												moved(
													list.items.map((c) => c.id),
													index,
													step
												)
											)
										}
									/>
								))}
							</ul>
						</Panel>
					)}
				</QueryView>
			)}
			{canManage ? (
				<CategoryDialog
					category={editing}
					onOpenChange={setDialogOpen}
					onSave={(draft) => save.mutate(draft)}
					open={dialogOpen}
					saving={save.isPending}
				/>
			) : null}
		</>
	);
}
