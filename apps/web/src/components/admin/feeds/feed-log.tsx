"use client";

import { Button } from "@hype/ui/components/button";
import { ScrollTextIcon } from "lucide-react";
import Link from "next/link";

import { RelativeTime } from "@/components/site/relative-time";

import { Section } from "../shared";
import type { FeedAction, FeedLogEntry } from "./types";

const VERBS: Record<FeedAction, string> = {
	create: "Added",
	delete: "Deleted",
	pause: "Paused",
	resume: "Resumed",
	test: "Tested",
	update: "Changed",
};

/** Lines shown here; the full history is in the staff audit log. */
const SHOWN = 8;

/**
 * Where the page's actions are logged: the newest lines of the staff audit
 * log that are about feeds, with who did what and when.
 */
export function FeedLog({ entries }: { entries: FeedLogEntry[] }) {
	return (
		<Section
			actions={
				<Button
					nativeButton={false}
					render={<Link href="/admin/logs" />}
					size="sm"
					variant="outline"
				>
					<ScrollTextIcon /> Staff audit log
				</Button>
			}
			description="Adding, changing, pausing, deleting and testing a feed each write one line to the staff audit log, with who did it."
			title="Recent changes"
		>
			{entries.length === 0 ? (
				<p className="rounded-2xl bg-card px-4 py-3 text-muted-foreground text-sm">
					No changes yet.
				</p>
			) : (
				<ul className="overflow-hidden rounded-2xl bg-card py-1">
					{entries.slice(0, SHOWN).map((entry) => (
						<li
							className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2 text-sm"
							key={entry.id}
						>
							<span className="font-medium">
								{VERBS[entry.action]} {entry.feedName}
							</span>
							{entry.detail ? (
								<span className="min-w-0 text-muted-foreground">
									{entry.detail}
								</span>
							) : null}
							<span className="ml-auto whitespace-nowrap text-muted-foreground text-xs">
								{entry.actor.name} · <RelativeTime date={entry.at} withTitle />
							</span>
						</li>
					))}
				</ul>
			)}
		</Section>
	);
}
