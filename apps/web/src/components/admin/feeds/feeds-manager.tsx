"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { QueryState } from "@/components/site/query-state";
import { toast } from "@/lib/toast";

import { errorMessage, Section, TableSkeleton } from "../shared";
import { StatTile } from "./feed-bits";
import { FeedDeleteDialog, FeedTestDialog } from "./feed-dialogs";
import { FeedFormDialog } from "./feed-form-dialog";
import { needsAttention, sortByHealth } from "./feed-health";
import { FeedLog } from "./feed-log";
import type { TestState } from "./feed-test-panel";
import type { FeedsSource } from "./feeds-source";
import { FeedsTable } from "./feeds-table";
import type { AdminFeed } from "./types";

const FEEDS_KEY = ["admin", "feeds"] as const;

function Summary({ feeds, now }: { feeds: AdminFeed[]; now: number }) {
	const running = feeds.filter((feed) => !feed.paused);
	const paused = feeds.length - running.length;
	const today = feeds.reduce((sum, feed) => sum + feed.postsToday, 0);
	const allowed = running.reduce((sum, feed) => sum + feed.dailyCap, 0);
	const skipped = feeds.reduce((sum, feed) => sum + feed.skippedToday, 0);
	const troubled = feeds.filter((feed) => needsAttention(feed, now));
	return (
		<div className="grid grid-cols-3 gap-2 sm:gap-3">
			<StatTile
				hint={
					paused > 0
						? `of ${feeds.length}, ${paused} paused`
						: `of ${feeds.length}`
				}
				label="Feeds running"
				value={running.length}
			/>
			<StatTile
				hint={`of ${allowed} allowed${skipped > 0 ? `, ${skipped} skipped` : ""}`}
				label="Posts today"
				value={today}
			/>
			<StatTile
				alert={troubled.length > 0}
				hint={
					troubled.length > 0
						? troubled.map((feed) => feed.bot.name).join(", ")
						: "Every running feed is healthy"
				}
				label="Need a look"
				value={troubled.length}
			/>
		</div>
	);
}

/**
 * The admin "News feeds" page body: the feeds with their health, add, edit,
 * test, pause and delete, and the log lines those actions write. `source` is
 * the API, or sample data on the preview page.
 */
export function FeedsManager({
	source,
	now: initialNow,
}: {
	source: FeedsSource;
	/** The server's clock at render, so both sides draw the same health. */
	now: number;
}) {
	const queryClient = useQueryClient();
	const [now, setNow] = useState(initialNow);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);

	const [formOpen, setFormOpen] = useState(false);
	const [editing, setEditing] = useState<AdminFeed | null>(null);
	const [deleting, setDeleting] = useState<AdminFeed | null>(null);
	const [testing, setTesting] = useState<AdminFeed | null>(null);
	const [testState, setTestState] = useState<TestState>({ status: "idle" });

	const snapshot = useQuery({ queryFn: source.load, queryKey: FEEDS_KEY });
	const refresh = () => queryClient.invalidateQueries({ queryKey: FEEDS_KEY });
	const onError = (error: unknown) => toast.error(errorMessage(error));

	const pause = useMutation({
		mutationFn: ({ feed, paused }: { feed: AdminFeed; paused: boolean }) =>
			source.setPaused(feed.id, paused),
		onError,
		onSuccess: async (_data, { feed, paused }) => {
			await refresh();
			toast.success(
				paused
					? `Paused ${feed.bot.name}. It posts nothing until you resume it.`
					: `Resumed ${feed.bot.name}. It posts the next new item.`
			);
		},
	});
	const remove = useMutation({
		mutationFn: ({ feed, posts }: { feed: AdminFeed; posts: boolean }) =>
			source.remove(feed.id, posts),
		onError,
		onSuccess: async (_data, { feed, posts }) => {
			await refresh();
			toast.success(
				posts
					? `Deleted ${feed.bot.name} and its posts`
					: `Deleted ${feed.bot.name}. Its posts stay.`
			);
		},
	});
	const test = useMutation({
		mutationFn: (url: string) => source.test(url),
		onError: (error) =>
			setTestState({ message: errorMessage(error), status: "error" }),
		onMutate: () => setTestState({ status: "pending" }),
		onSuccess: (result, url) => {
			setTestState({ result, status: "done", url });
			refresh();
		},
	});

	const feeds = sortByHealth(snapshot.data?.feeds ?? [], now);
	const openForm = (feed: AdminFeed | null) => {
		setEditing(feed);
		setFormOpen(true);
	};
	const startTest = (feed: AdminFeed) => {
		setTesting(feed);
		test.mutate(feed.url);
	};
	const addButton = (
		<Button onClick={() => openForm(null)} size="sm">
			<PlusIcon /> Add feed
		</Button>
	);

	return (
		<div className="space-y-8">
			{source.notice ? (
				<p className="rounded-2xl bg-brand/10 px-4 py-2.5 text-sm">
					{source.notice}
				</p>
			) : null}
			<QueryState
				empty={
					<Empty className="rounded-2xl bg-card">
						<EmptyHeader>
							<EmptyTitle>No feeds yet</EmptyTitle>
							<EmptyDescription>
								Add an RSS or Atom feed and a bot posts its new items to the
								Activity feed.
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>{addButton}</EmptyContent>
					</Empty>
				}
				error={snapshot.data ? null : snapshot.error}
				errorTitle="Couldn't load the feeds"
				isEmpty={feeds.length === 0}
				loading={snapshot.isPending}
				onRetry={() => snapshot.refetch()}
				skeleton={<TableSkeleton rows={5} />}
			>
				<Summary feeds={feeds} now={now} />
				<Section
					actions={addButton}
					description="Feeds that need a look come first. Paused feeds are last."
					title="Feeds"
				>
					<FeedsTable
						actions={{
							busyId: pause.isPending
								? (pause.variables?.feed.id ?? null)
								: null,
							onDelete: setDeleting,
							onEdit: openForm,
							onPause: (feed, paused) => pause.mutate({ feed, paused }),
							onTest: startTest,
						}}
						feeds={feeds}
						now={now}
					/>
				</Section>
			</QueryState>
			{snapshot.data ? <FeedLog entries={snapshot.data.log} /> : null}
			<FeedFormDialog
				feed={editing}
				onChanged={refresh}
				onOpenChange={setFormOpen}
				open={formOpen}
				others={feeds
					.filter((feed) => feed.id !== editing?.id)
					.map((feed) => ({ name: feed.bot.name, url: feed.url }))}
				source={source}
			/>
			<FeedDeleteDialog
				feed={deleting}
				onConfirm={(feed, posts) => {
					setDeleting(null);
					remove.mutate({ feed, posts });
				}}
				onOpenChange={(open) => {
					if (!open) {
						setDeleting(null);
					}
				}}
			/>
			<FeedTestDialog
				feed={testing}
				onOpenChange={(open) => {
					if (!open) {
						setTesting(null);
					}
				}}
				onRetest={startTest}
				state={testState}
			/>
		</div>
	);
}
