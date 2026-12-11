"use client";

import type {
	CollectionItemsResult,
	MyCollection,
	MyCollections,
} from "@hype/contracts/workshop-social";
import {
	WORKSHOP_COLLECTION_ITEMS_MAX,
	WORKSHOP_COLLECTION_TITLE_MAX,
	WORKSHOP_COLLECTIONS_MAX,
} from "@hype/contracts/workshop-social";
import { Badge } from "@hype/ui/components/badge";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useId, useState } from "react";
import { QueryView } from "@/components/site/query-state";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { socialErrorToast } from "./social-feedback";

const MINE = "/api/workshop/collections/mine";

/** Layout only: a viewer's collections, never shown. */
const SAMPLE_COLLECTIONS: MyCollections = {
	items: [
		"Winter maps",
		"Best payload sounds",
		"Saved for later",
		"Community favourites",
	].map(
		(title, n): MyCollection => ({
			contains: n === 0,
			id: `sample-${n}`,
			itemCount: 4 + n * 3,
			title,
			visibility: n === 2 ? "unlisted" : "public",
		})
	),
	max: WORKSHOP_COLLECTIONS_MAX,
};

/**
 * "Add to collection": the viewer's collections with a tick on the ones that
 * already hold the submission (ticking saves at once), and a field to start
 * a new collection with it. Render it only for a signed-in viewer.
 */
export function AddToCollectionDialog({
	submissionId,
	title,
	open,
	onOpenChange,
}: {
	submissionId: string;
	/** The submission's title. */
	title: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const id = useId();
	const nameId = `collection-name-${id}`;
	const queryClient = useQueryClient();
	const queryKey = ["workshop", "collections", "mine", submissionId];
	const query = useQuery({
		enabled: open,
		queryFn: () => api.get<MyCollections>(MINE, { submission: submissionId }),
		queryKey,
	});
	// "In N collections" on the submission page follows these changes.
	const changed = () => {
		queryClient.invalidateQueries({
			queryKey: ["workshop", "submission", submissionId],
		});
	};
	const itemPath = (collectionId: string) =>
		`/api/workshop/collections/${collectionId}/items/${submissionId}`;

	const toggle = useMutation({
		mutationFn: ({
			add,
			collectionId,
		}: {
			add: boolean;
			collectionId: string;
		}) =>
			add
				? api.put<CollectionItemsResult>(itemPath(collectionId))
				: api.delete<CollectionItemsResult>(itemPath(collectionId)),
		onError: (error) => {
			socialErrorToast(error);
			queryClient.invalidateQueries({ queryKey });
		},
		onSuccess: (data, { add, collectionId }) => {
			queryClient.setQueryData<MyCollections>(queryKey, (old) =>
				old
					? {
							...old,
							items: old.items.map((c) =>
								c.id === collectionId
									? { ...c, contains: add, itemCount: data.itemCount }
									: c
							),
						}
					: old
			);
			changed();
		},
	});

	const [name, setName] = useState("");
	const form = useFormErrors();
	const create = useMutation({
		mutationFn: async (collectionTitle: string) => {
			const made = await api.post<{ id: string }>("/api/workshop/collections", {
				title: collectionTitle,
			});
			await api.put<CollectionItemsResult>(itemPath(made.id));
			return collectionTitle;
		},
		onError: socialErrorToast,
		// Also after a failure: the collection may exist without the item.
		onSettled: () => queryClient.invalidateQueries({ queryKey }),
		onSuccess: (collectionTitle) => {
			setName("");
			toast.success(`Added to your new collection "${collectionTitle}".`);
			changed();
		},
	});

	const atLimit = query.data
		? query.data.items.length >= query.data.max
		: false;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Add to collection</DialogTitle>
					<DialogDescription>
						Tick the collections that should hold "{title}". Each tick is saved
						right away.
					</DialogDescription>
				</DialogHeader>
				<QueryView
					data={query.data}
					empty={
						<p className="bg-tint text-muted-foreground rounded-lg px-3 py-4 text-sm">
							You have no collections yet. Name one below and this submission
							becomes its first item.
						</p>
					}
					error={query.error}
					errorTitle="Couldn't load your collections"
					isEmpty={(data) => data.items.length === 0}
					label="Loading your collections"
					loading={query.isPending}
					onRetry={() => query.refetch()}
					sample={SAMPLE_COLLECTIONS}
				>
					{(data) => (
						<ul className="space-y-1.5">
							{data.items.map((c) => {
								const full =
									!c.contains && c.itemCount >= WORKSHOP_COLLECTION_ITEMS_MAX;
								const saving =
									toggle.isPending && toggle.variables?.collectionId === c.id;
								return (
									<li key={c.id}>
										<label
											className="bg-tint hover:bg-tint-strong flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 has-disabled:cursor-not-allowed"
											htmlFor={`collection-${c.id}`}
										>
											<Checkbox
												checked={c.contains}
												disabled={full || saving}
												id={`collection-${c.id}`}
												onCheckedChange={(checked) =>
													toggle.mutate({
														add: checked === true,
														collectionId: c.id,
													})
												}
											/>
											<span className="min-w-0 flex-1">
												<span className="block truncate font-medium">
													{c.title}
												</span>
												<span className="text-muted-foreground block text-xs">
													{full
														? `Full: it holds ${WORKSHOP_COLLECTION_ITEMS_MAX} submissions, the most a collection can`
														: countLabel(c.itemCount, "submission")}
												</span>
											</span>
											{c.visibility === "unlisted" ? (
												<Badge variant="secondary">Unlisted</Badge>
											) : null}
										</label>
									</li>
								);
							})}
						</ul>
					)}
				</QueryView>
				{atLimit ? (
					<p className="text-muted-foreground text-sm">
						You have {query.data?.max} collections, the most a player can have.
						Delete one to start another.
					</p>
				) : (
					<form
						className="space-y-2"
						noValidate
						onSubmit={form.onSubmit(
							() => create.mutate(name.trim()),
							() => ({
								[nameId]: name.trim() ? null : "Give the collection a name.",
							})
						)}
					>
						<Field>
							<FieldLabel htmlFor={nameId}>New collection</FieldLabel>
							<div className="flex gap-2">
								<Input
									id={nameId}
									maxLength={WORKSHOP_COLLECTION_TITLE_MAX}
									onChange={(e) => {
										setName(e.target.value);
										form.clear(nameId);
									}}
									placeholder="For example: Winter maps"
									value={name}
									{...form.invalid(nameId)}
								/>
								<Button disabled={create.isPending} type="submit">
									{create.isPending ? "Creating" : "Create and add"}
								</Button>
							</div>
							{form.error(nameId)}
							<FieldDescription>
								A new collection is public. You can make it unlisted when you
								edit it.
							</FieldDescription>
						</Field>
					</form>
				)}
				<DialogFooter>
					<Link
						className={cn(buttonVariants({ variant: "ghost" }))}
						href={"/workshop/collections?scope=mine" as Route}
					>
						My collections
					</Link>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Done
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
