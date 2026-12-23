"use client";

// The past events the event form can copy contracts from (#1148, #1495), and
// the note and the failed-to-load box its dialogs use.
import type {
	PastEventContracts,
	PastEventContractsResult,
} from "@hype/contracts/events";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { api } from "@/lib/api-client";
import { countLabel, formatDate } from "@/lib/format";

const PAST_KEY = ["events", "mine", "contracts"];

export const Note = ({ children }: { children: ReactNode }) => (
	<p className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
		{children}
	</p>
);

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tint p-3">
			<p className="text-muted-foreground text-sm">
				This did not load. Check your connection.
			</p>
			<Button onClick={onRetry} size="sm" type="button" variant="outline">
				Try again
			</Button>
		</div>
	);
}

/** What a copy of the event's contracts starts with, by name. */
const contractNames = ({ campaign, contracts }: PastEventContracts): string[] =>
	[...(campaign?.contracts ?? []), ...contracts].map((c) => c.name);

/** The player's past events that had contracts; picking one copies them all. */
export function PastContracts({
	onPick,
}: {
	onPick: (event: PastEventContracts) => void;
}) {
	const past = useQuery({
		queryFn: () =>
			api.get<PastEventContractsResult>("/api/events/mine/contracts"),
		queryKey: PAST_KEY,
	});
	if (past.isPending) {
		return <Note>Loading your past events</Note>;
	}
	if (!past.data) {
		return <LoadFailed onRetry={() => past.refetch()} />;
	}
	if (past.data.items.length === 0) {
		return (
			<Note>
				None of your past events had a contract. Add one here instead.
			</Note>
		);
	}
	return (
		<ul className="max-h-80 space-y-1 overflow-y-auto">
			{past.data.items.map((event) => {
				const names = contractNames(event);
				return (
					<li key={event.id}>
						<button
							className="w-full rounded-lg p-2 text-left outline-none hover:bg-tint focus-visible:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
							onClick={() => onPick(event)}
							type="button"
						>
							<span className="flex items-baseline gap-2">
								<span className="min-w-0 truncate font-semibold text-sm">
									{event.title}
								</span>
								<time
									className="ml-auto shrink-0 text-muted-foreground text-xs"
									dateTime={event.startAt}
								>
									{formatDate(event.startAt)}
								</time>
							</span>
							<span className="mt-0.5 line-clamp-2 text-muted-foreground text-xs">
								{countLabel(names.length, "contract")}: {names.join(", ")}
							</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}
