"use client";

import type { StaffSubmissionPick } from "@hype/contracts/staff-items";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ExternalLinkIcon, HammerIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { SearchField } from "@/components/admin/kit/controls";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { QueryView } from "@/components/site/query-state";
import { SKULLET_BLOCK } from "@/components/site/skullet";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { errorMessage } from "@/lib/api-client";

import { ItemThumb } from "./item-bits";
import { fetchSubmissions, ITEMS_KEY } from "./items-api";
import { cleanItemName } from "./items-format";
import { itemHref } from "./items-table";

export const newFromSubmissionHref = (id: string) =>
	`/admin/items/new?submission=${id}` as Route;

const sampleSubmission = (
	id: string,
	title: string,
	result: string
): StaffSubmissionPick => ({
	author: "Workshop author",
	createdAt: "2026-11-20T10:00:00.000Z",
	id,
	image: "",
	itemName: title,
	itemRarity: "Rare",
	itemType: "hat",
	result,
	title,
	usedByItemId: null,
});

/** Layout only, never shown: a page of submissions while they load. */
const SAMPLE_SUBMISSIONS: { items: StaffSubmissionPick[] } = {
	items: [
		sampleSubmission("s1", "The Frontier Fedora", "pending"),
		sampleSubmission("s2", "Scout's Summer Cap", "accepted"),
		sampleSubmission("s3", "Medic's Winter Scarf", "pending"),
		sampleSubmission("s4", "The Bombastic Beanie", "pending"),
		sampleSubmission("s5", "Engineer's Hard Hat", "accepted"),
		sampleSubmission("s6", "The Pyro Party Hat", "pending"),
	],
};

function SubmissionRow({
	submission,
	isSample,
}: {
	submission: StaffSubmissionPick;
	/** Draws the picture's box without loading it. */
	isSample: boolean;
}) {
	return (
		<li className="flex items-center gap-3 rounded-lg bg-tint p-2.5">
			{isSample ? (
				<span className="size-11 shrink-0 rounded-md" {...SKULLET_BLOCK} />
			) : (
				<ItemThumb
					className="size-11"
					image={submission.image}
					name={submission.itemName || submission.title}
					preview={false}
					quality={submission.itemRarity}
				/>
			)}
			<div className="min-w-0 flex-1">
				<p className="truncate font-medium text-sm">{submission.title}</p>
				<p className="truncate text-muted-foreground text-xs">
					{cleanItemName(submission.itemName) || "No item name"},{" "}
					{submission.itemRarity || "no rarity"} {submission.itemType || "item"}
					, by {submission.author}
				</p>
				<div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
					<StatusPill tone={submission.result === "accepted" ? "good" : "wait"}>
						{submission.result === "accepted" ? "Accepted" : "Pending"}
					</StatusPill>
					<StaffTime
						className="text-muted-foreground"
						date={submission.createdAt}
						dateOnly
						relative={false}
					/>
					<Link
						className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
						href={`/workshop/${submission.id}` as Route}
						prefetch={false}
						target="_blank"
					>
						Submission
						<ExternalLinkIcon aria-hidden className="size-3" />
						<span className="sr-only">(opens in a new tab)</span>
					</Link>
				</div>
			</div>
			{submission.usedByItemId ? (
				<Button
					nativeButton={false}
					render={<Link href={itemHref(submission.usedByItemId)} />}
					size="sm"
					variant="outline"
				>
					Open its item
				</Button>
			) : (
				<Button
					nativeButton={false}
					render={<Link href={newFromSubmissionHref(submission.id)} />}
					size="sm"
				>
					Use
				</Button>
			)}
		</li>
	);
}

/**
 * "Create from a workshop submission" (owner role): pick a pending or
 * accepted item submission; the editor opens prefilled with it. The
 * submission page itself is only linked from here.
 */
export function SubmissionPicker() {
	const [open, setOpen] = useState(false);
	const [text, setText] = useState("");
	const q = useDebouncedValue(text.trim(), 300);
	const { data, isPending, error } = useQuery({
		enabled: open,
		placeholderData: keepPreviousData,
		queryFn: () => fetchSubmissions(q),
		queryKey: [...ITEMS_KEY, "submissions", q],
	});
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button variant="secondary" />}>
				<HammerIcon />
				From the workshop
			</DialogTrigger>
			<DialogContent className="sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>Create from a workshop submission</DialogTitle>
					<DialogDescription>
						Pick a pending or accepted item submission. The editor opens with
						its name, look and suggested price. Nothing is saved until you save
						the item.
					</DialogDescription>
				</DialogHeader>
				<SearchField
					label="Search submissions by title"
					onChange={setText}
					placeholder="Submission title"
					value={text}
				/>
				{error && !data ? (
					<p className="text-destructive text-sm" role="alert">
						{errorMessage(error, "Could not load the submissions.")}
					</p>
				) : (
					<QueryView
						data={data}
						empty={
							<p className="rounded-lg bg-tint p-4 text-muted-foreground text-sm">
								{q
									? "No pending or accepted item submission has this in its title."
									: "There are no pending or accepted item submissions."}
							</p>
						}
						isEmpty={(list) => list.items.length === 0}
						label="Loading submissions"
						loading={isPending}
						sample={SAMPLE_SUBMISSIONS}
					>
						{(list, isSample) => (
							<ul className="max-h-96 space-y-1.5 overflow-y-auto">
								{list.items.map((submission) => (
									<SubmissionRow
										isSample={isSample}
										key={submission.id}
										submission={submission}
									/>
								))}
							</ul>
						)}
					</QueryView>
				)}
			</DialogContent>
		</Dialog>
	);
}
