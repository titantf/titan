"use client";

import type {
	StaffForumCategoryList,
	StaffThreadRow,
} from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { hexColor } from "@/components/forum/author-chip";
import { QueryView } from "@/components/site/query-state";
import { api, errorMessage } from "@/lib/api-client";

import { SAMPLE_CATEGORIES } from "./category-sample";
import {
	FORUM_KEY,
	FORUM_STAFF_API,
	MAX_THREAD_CATEGORIES,
} from "./forum-shared";

export const CATEGORIES_KEY = [...FORUM_KEY, "categories"] as const;

export const fetchStaffCategories = () =>
	api.get<StaffForumCategoryList>(`${FORUM_STAFF_API}/categories`);

function Picker({
	thread,
	saving,
	onCancel,
	onSave,
}: {
	thread: StaffThreadRow;
	saving: boolean;
	onCancel: () => void;
	onSave: (ids: string[]) => void;
}) {
	const [picked, setPicked] = useState<string[]>(() =>
		thread.categories.map((c) => c.id)
	);
	const { data, isPending, error, refetch } = useQuery({
		queryFn: fetchStaffCategories,
		queryKey: CATEGORIES_KEY,
	});
	const full = picked.length >= MAX_THREAD_CATEGORIES;
	const toggle = (id: string, checked: boolean) =>
		setPicked((prev) => {
			const others = prev.filter((p) => p !== id);
			return checked ? [...others, id] : others;
		});
	return (
		<form
			className="space-y-4"
			onSubmit={(e) => {
				e.preventDefault();
				onSave(picked);
			}}
		>
			<DialogHeader>
				<DialogTitle>Edit categories</DialogTitle>
				<DialogDescription>
					Choose up to {MAX_THREAD_CATEGORIES} for “{thread.title}”. The change
					is saved in the staff log.
				</DialogDescription>
			</DialogHeader>
			{error && !data ? (
				<div className="space-y-2 rounded-lg bg-tint p-3">
					<p className="font-medium">Could not load the categories</p>
					<p className="text-muted-foreground">
						{errorMessage(error, "Check your connection and try again.")}
					</p>
					<Button
						onClick={() => refetch()}
						size="sm"
						type="button"
						variant="secondary"
					>
						Try again
					</Button>
				</div>
			) : (
				<QueryView
					data={data}
					empty={
						<p className="rounded-lg bg-tint p-3 text-muted-foreground">
							There are no categories yet. An admin can add one under
							Categories.
						</p>
					}
					isEmpty={(list) => list.items.length === 0}
					label="Loading the categories"
					loading={isPending}
					sample={SAMPLE_CATEGORIES}
				>
					{(list) => (
						<fieldset className="max-h-72 space-y-1 overflow-y-auto">
							<legend className="sr-only">Categories</legend>
							{list.items.map((c) => {
								const checked = picked.includes(c.id);
								return (
									<label
										className="flex min-h-9 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-tint has-data-disabled:cursor-not-allowed has-data-disabled:opacity-60"
										htmlFor={`thread-category-${c.id}`}
										key={c.id}
									>
										<Checkbox
											checked={checked}
											disabled={saving || (full && !checked)}
											id={`thread-category-${c.id}`}
											onCheckedChange={(next) => toggle(c.id, next === true)}
										/>
										<span
											aria-hidden
											className="size-2.5 shrink-0 rounded-full bg-muted-foreground"
											style={{ backgroundColor: hexColor(c.color) }}
										/>
										<span className="min-w-0 truncate">{c.name}</span>
									</label>
								);
							})}
						</fieldset>
					)}
				</QueryView>
			)}
			<p
				aria-live="polite"
				className="text-muted-foreground text-xs tabular-nums"
				role="status"
			>
				{picked.length} of {MAX_THREAD_CATEGORIES} chosen
				{full ? ". Untick one to choose another." : ""}
			</p>
			<DialogFooter>
				<Button onClick={onCancel} type="button" variant="secondary">
					Cancel
				</Button>
				<Button disabled={saving || !data} type="submit">
					Save categories
				</Button>
			</DialogFooter>
		</form>
	);
}

/** Tick the categories a thread belongs to (at most MAX_THREAD_CATEGORIES). */
export function ThreadCategoriesDialog({
	thread,
	open,
	saving,
	onOpenChange,
	onSave,
}: {
	thread: StaffThreadRow | null;
	open: boolean;
	saving: boolean;
	onOpenChange: (open: boolean) => void;
	onSave: (thread: StaffThreadRow, ids: string[]) => void;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open && thread !== null}>
			<DialogContent>
				{thread ? (
					<Picker
						key={thread.id}
						onCancel={() => onOpenChange(false)}
						onSave={(ids) => onSave(thread, ids)}
						saving={saving}
						thread={thread}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
