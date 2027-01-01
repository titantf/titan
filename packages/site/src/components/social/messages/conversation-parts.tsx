"use client";

// What every conversation page is made of, with one player (conversation.tsx)
// or with several (groups/group-pane.tsx).
import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";

import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError } from "@/components/site/query-state";
import { SampleSkeleton } from "@/components/site/skullet";

import { type Asked, askedAt, type OlderQuery, olderStep } from "./older-step";

export const FRAME = "flex min-h-0 flex-1 flex-col";

/**
 * Where the list is not beside the conversation: on phones, and on the website
 * while its `@container/chat` is too narrow for both. In the launcher its window
 * decides (`data-chat-back`, apps/desktop/src/site/site.css).
 */
export function BackToInbox() {
	return (
		<Button
			aria-label="Back to messages"
			className="rounded-full md:hidden md:@max-[40rem]/chat:inline-flex"
			data-chat-back
			nativeButton={false}
			render={<Link href="/messages" />}
			size="icon-lg"
			title="Back to messages"
			variant="ghost"
		>
			<ArrowLeftIcon />
		</Button>
	);
}

/** A line in place of the box, or above it. */
export function Note({ children }: { children: ReactNode }) {
	return (
		<div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 px-4 py-4 text-center text-muted-foreground text-sm">
			{children}
		</div>
	);
}

/**
 * The control above the oldest loaded message. A press lasts until the page is
 * there or failed, also when the conversation is read again meanwhile.
 */
export function OlderMessages({
	query,
}: {
	query: OlderQuery & {
		error: unknown;
		fetchNextPage: (options?: { cancelRefetch?: boolean }) => unknown;
		isFetchingNextPage: boolean;
	};
}) {
	// Read here at every render: the query only tells of changes in what was
	// read from it, and a press has to know of a refresh that began before it.
	const {
		data,
		errorUpdateCount,
		fetchNextPage,
		fetchStatus,
		hasNextPage,
		isFetchingNextPage,
		isFetchNextPageError,
	} = query;
	const now = {
		data,
		errorUpdateCount,
		fetchStatus,
		hasNextPage,
		isFetchNextPageError,
	};
	const [asked, setAsked] = useState<Asked | null>(null);
	const step = asked ? olderStep(asked, now) : "done";
	if (asked && step === "done") {
		setAsked(null);
	}
	useEffect(() => {
		if (step === "ask") {
			fetchNextPage({ cancelRefetch: false });
		}
	}, [fetchNextPage, step]);
	const ask = () => setAsked(askedAt(now));

	if (isFetchingNextPage || step !== "done") {
		return (
			<div className="pb-3">
				<MoreSkeleton
					className="h-10 rounded-xl"
					label="Loading older messages"
				/>
			</div>
		);
	}
	if (isFetchNextPageError) {
		return (
			<div className="pb-3">
				<QueryError
					error={query.error}
					onRetry={ask}
					title="Couldn't load older messages"
				/>
			</div>
		);
	}
	return hasNextPage ? (
		<div className="flex justify-center pb-3">
			<Button onClick={ask} size="sm" variant="outline">
				Show older messages
			</Button>
		</div>
	) : null;
}

/** Without a conversation: why, and the way back to a hidden list. */
export function ConversationNotice({ children }: { children: ReactNode }) {
	return (
		<div className={FRAME}>
			<h1 className="sr-only">Messages</h1>
			<div
				className="px-3 py-3 md:hidden md:@max-[40rem]/chat:block"
				data-chat-back
			>
				<BackToInbox />
			</div>
			{children}
		</div>
	);
}

export function ConversationError({
	error,
	onRetry,
}: {
	error: unknown;
	onRetry: () => void;
}) {
	return (
		<ConversationNotice>
			<QueryError
				error={error}
				onRetry={onRetry}
				title="Couldn't load this conversation"
			/>
		</ConversationNotice>
	);
}

/** A conversation while it loads: `children` are its sample messages. */
export function ConversationShape({
	children,
	header,
	id,
}: {
	children: ReactNode;
	header: ReactNode;
	/** The skeleton's own name. */
	id: string;
}) {
	return (
		<SampleSkeleton id={id} label="Loading the conversation">
			<div className={FRAME}>
				{header}
				{children}
				<div className="px-4 pt-2 pb-4">
					<div className="h-10 rounded-[22px] bg-input" />
				</div>
			</div>
		</SampleSkeleton>
	);
}
