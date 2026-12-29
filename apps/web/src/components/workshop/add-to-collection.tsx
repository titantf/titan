"use client";

import {
	type CollectionItemsResult,
	type MyCollection,
	type MyCollections,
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
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { QueryView } from "@/components/site/query-state";
import { COLLECTIONS_PAGES } from "@/config/workshop-pages";
import { useFormErrors } from "@/hooks/use-form-errors";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { countLabel } from "@/lib/format";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { socialErrorText, socialErrorToast } from "./social-feedback";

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

interface Tick {
	add: boolean;
	collectionId: string;
	submissionId: string;
}

const itemPath = ({ collectionId, submissionId }: Omit<Tick, "add">) =>
	`/api/workshop/collections/${collectionId}/items/${submissionId}`;

/** The viewer's collections with the submission in or out of one of them. */
const withTick = (
	mine: MyCollections,
	{ add, collectionId }: Tick
): MyCollections => ({
	...mine,
	items: mine.items.map((c) =>
		c.id === collectionId && c.contains !== add
			? { ...c, contains: add, itemCount: c.itemCount + (add ? 1 : -1) }
			: c
	),
});

/**
 * "Add to collection": the viewer's collections with a tick on the ones that
 * already hold the submission (ticking saves at once), and a field to start
 * a new collection with it. Render it only for a signed-in viewer.
 */
export function AddToCollectionDialog({
	closed,
	submissionId,
	title,
	open,
	onOpenChange,
}: {
	/** A closed submission can leave a collection, but not join one. */
	closed: boolean;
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
	// "In N collections" on the submission page follows these changes, and so do
	// the pages of the collections that were open before.
	const changed = () => {
		queryClient.invalidateQueries({
			queryKey: ["workshop", "submission", submissionId],
		});
		queryClient.invalidateQueries({ queryKey: ["workshop", "collection"] });
	};
	const toggle = useInstantSave<Tick, CollectionItemsResult>({
		failed: () => "The collection was not changed",
		reason: socialErrorText,
		refresh: () => {
			queryClient.invalidateQueries({ queryKey });
			changed();
		},
		save: (tick) =>
			tick.add
				? api.put<CollectionItemsResult>(itemPath(tick))
				: api.delete<CollectionItemsResult>(itemPath(tick)),
		scope: ["collection-items", submissionId],
		views: [
			instantView<MyCollections, Tick, CollectionItemsResult>({
				queryKey,
				saved: (mine, tick, { itemCount }) => ({
					...mine,
					items: withTick(mine, tick).items.map((c) =>
						c.id === tick.collectionId ? { ...c, itemCount } : c
					),
				}),
				show: withTick,
			}),
		],
	});

	const [name, setName] = useState("");
	const form = useFormErrors();
	const attempt = useAttemptKey();
	// The collection that was made while the submission did not get in: trying
	// again adds it there, not to a second collection of the same name.
	const made = useRef<{ id: string; title: string } | null>(null);
	const collectionFor = async (collectionTitle: string) => {
		if (made.current?.title === collectionTitle) {
			return made.current.id;
		}
		const { id: newId } = await api.post<{ id: string }>(
			"/api/workshop/collections",
			{ title: collectionTitle },
			{ idempotencyKey: attempt.keyFor(collectionTitle) }
		);
		attempt.reset();
		made.current = { id: newId, title: collectionTitle };
		return newId;
	};
	const create = useMutation({
		mutationFn: async (collectionTitle: string) => {
			const collectionId = await collectionFor(collectionTitle);
			await api.put<CollectionItemsResult>(
				itemPath({ collectionId, submissionId })
			);
			return collectionTitle;
		},
		onError: (error) => {
			attempt.settle(error);
			// Deleted in the meantime.
			if (error instanceof ApiError && error.status === 404) {
				made.current = null;
			}
			socialErrorToast(error);
		},
		// Also after a failure: the collection may exist without the item.
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey });
		},
		onSuccess: (collectionTitle) => {
			made.current = null;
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
						<p className="rounded-lg bg-tint px-3 py-4 text-muted-foreground text-sm">
							{closed
								? "You have no collections yet."
								: "You have no collections yet. Name one below and this submission becomes its first item."}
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
								return (
									<li key={c.id}>
										<label
											className="flex cursor-pointer items-center gap-3 rounded-lg bg-tint px-3 py-2 hover:bg-tint-strong has-disabled:cursor-not-allowed"
											htmlFor={`collection-${c.id}`}
										>
											<Checkbox
												checked={c.contains}
												disabled={full || (closed && !c.contains)}
												id={`collection-${c.id}`}
												onCheckedChange={(checked) =>
													toggle.mutate({
														add: checked === true,
														collectionId: c.id,
														submissionId,
													})
												}
											/>
											<span className="min-w-0 flex-1">
												<span className="block truncate font-medium">
													{c.title}
												</span>
												<span className="block text-muted-foreground text-xs">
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
				{closed ? (
					<p className="text-muted-foreground text-sm">
						This submission is closed, so it can't be added to a collection.
					</p>
				) : null}
				{atLimit && !closed ? (
					<p className="text-muted-foreground text-sm">
						You have {query.data?.max} collections, the most a player can have.
						Delete one to start another.
					</p>
				) : null}
				{atLimit || closed ? null : (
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
								<Button busy={create.isPending} type="submit">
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
						href={COLLECTIONS_PAGES.mine.path}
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
