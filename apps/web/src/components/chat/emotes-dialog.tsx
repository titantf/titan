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
import { OptionSelect } from "@hype/ui/components/option-select";
import Link from "next/link";
import { useState } from "react";
import { ListToolbar } from "@/components/site/list-controls";
import { QueryView } from "@/components/site/query-state";

import { SAMPLE_EMOTES } from "./chat-samples";
import { useEmotes } from "./emote-picker";
import { EmotesBody } from "./emotes-body";

/** One clear pixel: a sample loads no picture. */
const CLEAR =
	"data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** Layout only, never shown. */
const SAMPLE: EmotesResponse = {
	items: SAMPLE_EMOTES.slice(0, 12).map((e) => ({ ...e, image: CLEAR })),
	quota: { limit: 10, used: 0 },
};

/** The emote gallery with its search and order kept here, not in the address. */
export function EmotesPanel({ data }: { data: EmotesResponse }) {
	const [q, setQ] = useState("");
	const [sort, setSort] = useState<EmoteSort>("popular");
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
							placeholder="Search emotes by name, description or submitter"
							type="search"
							value={q}
						/>
					}
				>
					<OptionSelect
						aria-label="Sort"
						className="min-w-32"
						onValueChange={setSort}
						options={EMOTE_SORT_OPTIONS}
						value={sort}
					/>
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
						sample={SAMPLE}
					>
						{(data) => <EmotesPanel data={data} />}
					</QueryView>
				</div>
			</DialogContent>
		</Dialog>
	);
}
