"use client";

import type { TicketGithub } from "@hype/contracts/support";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useSubmit } from "@/components/support/use-submit";
import { api } from "@/lib/api-client";

const SKIP_LABELS: Record<string, string> = {
	"not-a-bug": "Not a bug category.",
	staff: "Staff chose not to file it.",
	"staff-test": "Left out: a staff test.",
};

function statusText(g: TicketGithub, open: boolean): string {
	if (g.issue) {
		return g.duplicateOf
			? `Same bug as ticket #${g.duplicateOf}: added as a comment to its issue.`
			: "Opened from this ticket. Staff replies stay here.";
	}
	if (g.skip) {
		return SKIP_LABELS[g.skip] ?? "Not filed.";
	}
	if (!g.enabled) {
		return "GitHub filing is off on this server.";
	}
	if (!open) {
		return "Not filed: this case is closed.";
	}
	return g.error
		? `Filing failed, tried again for about a day: ${g.error}`
		: "Not filed yet: filed within a minute.";
}

/**
 * Staff panel of a bug ticket (#972): its public GitHub issue, and "Don't
 * file" / "File on GitHub" while it has none.
 */
export function TicketGithubPanel({
	github,
	number,
	open,
	staleKey,
}: {
	github: TicketGithub;
	number: number;
	/** A closed ticket is never filed by itself. */
	open: boolean;
	/** Client data on the same page that shows the old state after a change. */
	staleKey?: readonly string[];
}) {
	const queryClient = useQueryClient();
	const [state, setState] = useState(github);
	const set = useSubmit(
		(file: boolean) =>
			api.post<TicketGithub>(`/api/support/admin/tickets/${number}/github`, {
				file,
			}),
		{
			onSuccess: (saved) => {
				setState(saved);
				if (staleKey) {
					queryClient.invalidateQueries({ queryKey: staleKey });
				}
			},
			success: (g) =>
				g.issue ? `Filed as GitHub issue #${g.issue}.` : "Saved.",
		}
	);
	return (
		<section
			aria-label="GitHub issue"
			className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tint p-4"
		>
			<div className="min-w-0 space-y-1 text-sm">
				<div className="flex flex-wrap items-center gap-2">
					<h2 className="font-medium text-sm">GitHub issue</h2>
					{state.issue && state.url ? (
						<a
							className="font-medium text-primary underline-offset-4 hover:underline"
							href={state.url}
							rel="noopener noreferrer"
							target="_blank"
						>
							#{state.issue}
						</a>
					) : (
						<Badge variant="secondary">
							{state.skip ? "Not filed" : "None"}
						</Badge>
					)}
				</div>
				<p className="text-muted-foreground">{statusText(state, open)}</p>
			</div>
			{state.issue ? null : (
				<div className="flex gap-2">
					{state.skip ? null : (
						<Button
							busy={set.isPending}
							className="pointer-coarse:h-11 max-sm:h-11"
							onClick={() => set.mutate(false)}
							size="sm"
							variant="outline"
						>
							{"Don't file"}
						</Button>
					)}
					{state.enabled ? (
						<Button
							busy={set.isPending}
							className="pointer-coarse:h-11 max-sm:h-11"
							onClick={() => set.mutate(true)}
							size="sm"
						>
							{set.isPending ? "Filing…" : "File on GitHub"}
						</Button>
					) : null}
				</div>
			)}
		</section>
	);
}
