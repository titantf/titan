"use client";

import type { EmoteItem } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";

import { EmoteCell, Favourites, Submitter, When } from "./emote-cells";

const PAGE_SIZE = 25;

/** Searched words, marked in the emote names. */
type Words = readonly string[];

const EmptyRow = ({ children }: { children: ReactNode }) => (
	<p className="text-muted-foreground p-6 text-center text-sm">{children}</p>
);

/** The viewer's emotes; deletable within 1 hour of creation. */
export function MyEmotesTable({
	items,
	deleting,
	onDelete,
	words = [],
}: {
	items: EmoteItem[];
	deleting: boolean;
	onDelete: (id: string) => void;
	words?: Words;
}) {
	if (items.length === 0) {
		return (
			<EmptyRow>
				{words.length > 0
					? "None of your emotes match."
					: "No emotes found. Why not create one?"}
			</EmptyRow>
		);
	}
	const now = Date.now();
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead className="w-8" />
					<TableHead>Emote</TableHead>
					<TableHead>Favourites</TableHead>
					<TableHead>Created</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{items.map((emote) => (
					<TableRow key={emote.id}>
						<TableCell>
							{emote.deletableUntil &&
							new Date(emote.deletableUntil).getTime() > now ? (
								<Button
									aria-label="Delete emote"
									disabled={deleting}
									onClick={() => onDelete(emote.id)}
									size="icon-xs"
									title="Delete (possible within 1 hour of creation)"
									variant="ghost"
								>
									<XIcon />
								</Button>
							) : null}
						</TableCell>
						<TableCell>
							<EmoteCell emote={emote} words={words} />
						</TableCell>
						<TableCell>
							<Favourites emote={emote} />
						</TableCell>
						<TableCell>
							<When iso={emote.createdAt} />
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

/** The viewer's favourites. */
export function FavouritesTable({
	items,
	star,
	words = [],
}: {
	items: EmoteItem[];
	star: (emote: EmoteItem) => ReactNode;
	words?: Words;
}) {
	if (items.length === 0) {
		return (
			<EmptyRow>
				{words.length > 0
					? "None of your favourites match."
					: "Star an emote to add it to your favourites."}
			</EmptyRow>
		);
	}
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead className="w-8" />
					<TableHead>Submitter</TableHead>
					<TableHead>Emote</TableHead>
					<TableHead>Favourites</TableHead>
					<TableHead>Created</TableHead>
					<TableHead>Favourited</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{items.map((emote) => (
					<TableRow key={emote.id}>
						<TableCell>{star(emote)}</TableCell>
						<TableCell>
							<Submitter emote={emote} />
						</TableCell>
						<TableCell>
							<EmoteCell emote={emote} words={words} />
						</TableCell>
						<TableCell>
							<Favourites emote={emote} />
						</TableCell>
						<TableCell>
							<When iso={emote.createdAt} />
						</TableCell>
						<TableCell>
							{emote.favouritedAt ? <When iso={emote.favouritedAt} /> : null}
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

/**
 * Client-paginated table of every other emote (already filtered by the page
 * search; give it a `key` per search so it starts again on page 1).
 */
export function AllEmotesSection({
	items,
	star,
	words = [],
}: {
	items: EmoteItem[];
	/** Star button per row; omitted when signed out. */
	star?: (emote: EmoteItem) => ReactNode;
	words?: Words;
}) {
	const [page, setPage] = useState(1);
	const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
	const current = Math.min(page, pages);
	const pageItems = items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
	return (
		<section className="space-y-2">
			<h2 className="text-sm font-semibold">All emotes</h2>
			{items.length === 0 ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyTitle>No emotes</EmptyTitle>
						<EmptyDescription>
							{words.length > 0 ? "No other emotes match." : "No emotes yet."}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="overflow-x-auto rounded-lg border">
					<Table>
						<TableHeader>
							<TableRow>
								{star ? <TableHead className="w-8" /> : null}
								<TableHead>Submitter</TableHead>
								<TableHead>Emote</TableHead>
								<TableHead>Favourites</TableHead>
								<TableHead>Created</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{pageItems.map((emote) => (
								<TableRow key={emote.id}>
									{star ? <TableCell>{star(emote)}</TableCell> : null}
									<TableCell>
										<Submitter emote={emote} />
									</TableCell>
									<TableCell>
										<EmoteCell emote={emote} words={words} />
									</TableCell>
									<TableCell>
										<Favourites emote={emote} />
									</TableCell>
									<TableCell>
										<When iso={emote.createdAt} />
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			)}
			{pages > 1 ? (
				<div className="flex items-center justify-end gap-2 text-sm">
					<span className="text-muted-foreground">
						Page {current} of {pages}
					</span>
					<Button
						disabled={current <= 1}
						onClick={() => setPage(current - 1)}
						size="sm"
						variant="outline"
					>
						Previous
					</Button>
					<Button
						disabled={current >= pages}
						onClick={() => setPage(current + 1)}
						size="sm"
						variant="outline"
					>
						Next
					</Button>
				</div>
			) : null}
		</section>
	);
}
