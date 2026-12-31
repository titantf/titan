"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useState } from "react";
import { LiveTimeAgo } from "./countdown";
import { countLabel } from "./format";
import { QueryState } from "./query-state";
import { isCut } from "./safe-attempts";
import { CodeDigits } from "./safe-code-digits";
import type { SafeAttempt } from "./types";
import { UserChip } from "./user-chip";

/** Rows before "Show more": about one phone screen. */
const FIRST_ROWS = 10;

export interface AttemptsFeed {
	error: unknown;
	items: SafeAttempt[];
	loading: boolean;
	retry: () => unknown;
}

/** The codes tried on this safe, newest first, each as a row of digits. */
export function PastCodes({
	chance,
	feed,
	myAttempts,
	total,
}: {
	/** Percent of all codes that were tried. */
	chance: number;
	feed: AttemptsFeed;
	/** Codes this player tried on this safe, null when signed out. */
	myAttempts: number | null;
	/** All codes tried on this safe; the feed has only the latest of them. */
	total: number;
}) {
	const [all, setAll] = useState(false);
	const { items } = feed;
	const rows = all ? items : items.slice(0, FIRST_ROWS);
	const more = items.length - rows.length;
	const yours =
		myAttempts === null
			? ""
			: ` You tried ${countLabel(myAttempts, "code", "codes")}.`;
	const summary = `${chance.toFixed(2)}% of all codes were tried, none was right.${yours}`;
	return (
		<Card>
			<CardHeader>
				<CardTitle>Past codes</CardTitle>
				<CardDescription className="tabular-nums">{summary}</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<QueryState
					empty={
						<p className="text-muted-foreground text-sm">
							Nobody tried a code on this safe yet.
						</p>
					}
					error={feed.error}
					errorTitle="Couldn't load the past codes"
					isEmpty={items.length === 0}
					loading={feed.loading}
					onRetry={feed.retry}
					skeleton={<Skeleton className="h-24" />}
				>
					<ul aria-label="Past codes" className="space-y-2">
						{rows.map((attempt) => (
							<li className="flex items-center gap-3 text-sm" key={attempt.id}>
								<CodeDigits code={attempt.code} />
								<span className="flex min-w-0 flex-1 flex-col">
									<UserChip marks={false} user={attempt.user} />
									<span className="text-muted-foreground text-xs">
										<LiveTimeAgo date={attempt.createdAt} />
									</span>
								</span>
							</li>
						))}
					</ul>
					{more > 0 ? (
						<Button
							className="h-10 w-full"
							onClick={() => setAll(true)}
							type="button"
							variant="outline"
						>
							Show {more} more
						</Button>
					) : null}
					{more === 0 && isCut(items.length, total) ? (
						<p className="text-center text-muted-foreground text-xs tabular-nums">
							{`Showing the latest ${items.length} of ${total.toLocaleString("en-US")} codes.`}
						</p>
					) : null}
				</QueryState>
			</CardContent>
		</Card>
	);
}
