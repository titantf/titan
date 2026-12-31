"use client";

import type { HelperThankers } from "@hype/contracts/helpers";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQuery } from "@tanstack/react-query";

import { Person } from "@/components/admin/kit/person";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatViewerDate } from "@/lib/utc";

/** Who thanked one player, so staff can see whether these are real people. */
export function ThankersDialog({
	name,
	onOpenChange,
	open,
	userId,
}: {
	name: string;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	userId: string;
}) {
	const { data, error, isPending, refetch } = useQuery({
		enabled: open,
		queryFn: () => api.get<HelperThankers>(`/api/admin/helpers/${userId}`),
		queryKey: ["admin", "helpers", userId],
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Who thanked {name}</DialogTitle>
					<DialogDescription>
						The newest 50. A banned newcomer does not count.
					</DialogDescription>
				</DialogHeader>
				<QueryState
					empty={
						<p className="text-muted-foreground text-sm">
							Nobody yet: staff set this level by hand.
						</p>
					}
					error={firstLoadError({ data, error })}
					isEmpty={!data?.items.length}
					loading={isPending}
					onRetry={() => refetch()}
					skeleton={<SkeletonList className="h-11" count={4} />}
				>
					<ul className="space-y-1">
						{data?.items.map(({ banned, createdAt, user }) => (
							<li
								className="flex min-h-11 items-center justify-between gap-3"
								key={user.id}
							>
								<Person
									avatar={user.avatar}
									id={user.id}
									name={user.name}
									steamId={user.steamId}
									sub={banned ? "Banned, does not count" : user.steamId}
								/>
								<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
									{formatViewerDate(createdAt)}
								</span>
							</li>
						))}
					</ul>
				</QueryState>
			</DialogContent>
		</Dialog>
	);
}
