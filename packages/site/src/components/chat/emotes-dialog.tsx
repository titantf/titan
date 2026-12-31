"use client";

import type { EmotesResponse } from "@hype/contracts/chat";
import { EMOTE_SORT_OPTIONS, type EmoteSort } from "@hype/contracts/chat-lists";
import { SEARCH_QUERY_MAX } from "@hype/contracts/search-words";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { ListReset } from "@hype/ui/components/list-reset";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { defineList, oneOf } from "@hype/ui/lib/list-memory";
import Link from "next/link";
import { useState } from "react";
import { ListToolbar } from "@/components/site/list-controls";
import { QueryView } from "@/components/site/query-state";

import { SAMPLE_EMOTES_PAGE } from "./chat-samples";
import { useEmotes } from "./emote-picker";
import { EmotesBody } from "./emotes-body";

/** One order with the emotes page, kept for the next visit (#1623). */
const EMOTE_LIST = defineList<{ sort: EmoteSort }>("emotes", {
	sort: oneOf(
		EMOTE_SORT_OPTIONS.map(({ value }) => value),
		"popular"
	),
});

/** The emote gallery with its search and order kept here, not in the address. */
export function EmotesPanel({ data }: { data: EmotesResponse }) {
	const [q, setQ] = useState("");
	const { changed, reset, set, values } = useListMemory(EMOTE_LIST);
	const { sort } = values;
	return (
		<EmotesBody
			data={data}
			noMatches={
				<div className="space-y-3 py-8 text-center text-muted-foreground text-sm">
					<p>No emotes match “{q.trim()}”.</p>
					<Button
						onClick={() => setQ("")}
						size="sm"
						type="button"
						variant="outline"
					>
						Show all emotes
					</Button>
				</div>
			}
			q={q}
			signedIn={data.quota !== null}
			sort={sort}
			toolbar={() => (
				<ListToolbar
					search={
						<Input
							aria-label="Search emotes"
							maxLength={SEARCH_QUERY_MAX}
							onChange={(e) => setQ(e.target.value)}
							placeholder="Name, description or submitter"
							type="search"
							value={q}
						/>
					}
				>
					<OptionSelect
						aria-label="Sort"
						className="min-w-32"
						onValueChange={(next) => set({ sort: next })}
						options={EMOTE_SORT_OPTIONS}
						value={sort}
					/>
					<ListReset changed={changed} onReset={reset} />
				</ListToolbar>
			)}
		/>
	);
}

/** "Manage emotes" where you write: add, delete and star emotes in place. */
export function EmotesDialog({
	onOpenChange,
	open,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const emotes = useEmotes();
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-5xl">
				<DialogHeader>
					<DialogTitle>Emotes</DialogTitle>
					<DialogDescription>
						Use them anywhere as :name: in chat, posts and the forum.{" "}
						<Link href="/emotes">Open the emotes page</Link>
					</DialogDescription>
				</DialogHeader>
				<div className="min-w-0">
					<QueryView
						data={emotes.data}
						error={emotes.error}
						errorTitle="Couldn't load emotes"
						label="Loading emotes"
						loading={emotes.isPending}
						onRetry={() => emotes.refetch()}
						sample={SAMPLE_EMOTES_PAGE}
					>
						{(data) => <EmotesPanel data={data} />}
					</QueryView>
				</div>
			</DialogContent>
		</Dialog>
	);
}
