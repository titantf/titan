"use client";

// What a feed shows when it has nothing, each with a way on. A chunk of its
// own: feed.tsx loads it when a feed turns out empty.
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { useMe } from "@/hooks/use-me";
import { NewsSettingsDialog } from "./news/news-settings-dialog";
import type { FeedScope } from "./news/types";

function Nothing({
	actions,
	children,
	title,
}: {
	actions?: ReactNode;
	children: ReactNode;
	title: string;
}) {
	return (
		<Empty>
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{children}</EmptyDescription>
			</EmptyHeader>
			{actions ? (
				<EmptyContent className="flex-row flex-wrap justify-center">
					{actions}
				</EmptyContent>
			) : null}
		</Empty>
	);
}

function LinkButton({ children, to }: { children: ReactNode; to: string }) {
	return (
		<Button
			nativeButton={false}
			render={<Link href={to as Route} />}
			size="sm"
			variant="outline"
		>
			{children}
		</Button>
	);
}

/** The News filter with nothing in it. */
function NewsEmpty() {
	const me = useMe();
	const [open, setOpen] = useState(false);
	if (!me.data) {
		return (
			<Nothing title="No news to show">News bots have not posted yet.</Nothing>
		);
	}
	return (
		<>
			<Nothing
				actions={
					<Button onClick={() => setOpen(true)} size="sm" variant="outline">
						News settings
					</Button>
				}
				title="No news to show"
			>
				News bots have not posted yet, or you have hidden or muted them.
			</Nothing>
			<NewsSettingsDialog onOpenChange={setOpen} open={open} />
		</>
	);
}

export function FeedEmpty({
	onRecent,
	profile,
	scope,
}: {
	onRecent: () => void;
	/** On a player's profile. */
	profile: boolean;
	scope: FeedScope;
}) {
	const recent = (
		<Button onClick={onRecent} size="sm" variant="outline">
			See recent posts
		</Button>
	);
	if (profile) {
		return (
			<Nothing title="No posts found">This player has not posted yet.</Nothing>
		);
	}
	switch (scope) {
		case "foryou":
			return (
				<Nothing
					actions={
						<>
							<LinkButton to="/profiles">Find players</LinkButton>
							{recent}
						</>
					}
					title="Nothing for you yet"
				>
					Follow players or join a guild, and their posts show up here.
				</Nothing>
			);
		case "trending":
			return (
				<Nothing actions={recent} title="Nothing is trending">
					Posts that get likes and comments show up here.
				</Nothing>
			);
		case "following":
			return (
				<Nothing
					actions={<LinkButton to="/profiles">Find players</LinkButton>}
					title="Nothing here yet"
				>
					Posts by the players you follow show up here. Open a player's profile
					and press Follow.
				</Nothing>
			);
		case "guild":
			return (
				<Nothing title="No guild posts yet">
					Posts by your guild show up here. Write one and pick your guild as who
					can read it.
				</Nothing>
			);
		case "news":
			return <NewsEmpty />;
		default:
			return (
				<Nothing title="No posts found">
					Be the first to post something.
				</Nothing>
			);
	}
}
