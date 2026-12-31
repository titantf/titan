"use client";

import type { PageResult } from "@hype/contracts/pagination";
import type {
	LiveStatus,
	Person,
	SponsoredServer,
} from "@hype/contracts/support";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import type { Route } from "next";
import Link from "next/link";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { useEndless } from "@/components/site/use-endless";
import { listHref } from "@/lib/search-query";

import { usd } from "./format";
import { PersonAvatar } from "./person-chip";
import { ServerStatusBadge } from "./status-badge";

export type AdminServerRow = SponsoredServer & {
	live: LiveStatus | null;
	owner: Person;
};

const PATH = "/admin/support/servers";

/**
 * Every sponsored server order (#873): the server renders the first page,
 * the next pages load as the list end nears the screen.
 */
export function AdminServerList({
	first,
	limit,
	view,
}: {
	first: PageResult<AdminServerRow>;
	limit: number;
	/** The page's search, order and status; defaults are left out. */
	view: { q?: string; sort?: string; status?: string };
}) {
	const { items, lastPage, list } = useEndless<AdminServerRow>({
		first,
		key: (s) => s.id,
		path: "/api/support/admin/startups/orders",
		query: { ...view, limit },
		queryKey: ["support", "servers", "admin"],
	});
	// A real link to the next page, so "Load more" works before the script.
	const next =
		lastPage && lastPage.page < lastPage.pages
			? listHref(PATH, { ...view, page: lastPage.page + 1 })
			: undefined;
	return (
		<div className="space-y-3">
			<div className="overflow-hidden rounded-lg bg-tint">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead className="w-16">#</TableHead>
							<TableHead className="w-full sm:w-auto">Server</TableHead>
							<TableHead className="hidden md:table-cell">Sponsor</TableHead>
							<TableHead className="hidden sm:table-cell">Plan</TableHead>
							<TableHead className="hidden sm:table-cell">
								Next payment
							</TableHead>
							<TableHead className="text-right">Status</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{items.map((s) => (
							<TableRow key={s.id}>
								<TableCell className="font-mono text-xs">#{s.number}</TableCell>
								<TableCell className="w-full max-w-0">
									<Link
										className="wrap-anywhere block whitespace-normal font-medium hover:underline"
										href={`${PATH}/${s.number}` as Route}
									>
										{s.gamemode}
									</Link>
									<span className="wrap-anywhere block whitespace-normal text-muted-foreground text-xs">
										{s.hostname || "No hostname"} · {s.region}
										{s.live?.online
											? ` · ${s.live.players}/${s.live.maxPlayers} on ${s.live.map}`
											: ""}
									</span>
								</TableCell>
								<TableCell className="hidden md:table-cell">
									<div className="flex items-center gap-2">
										<PersonAvatar className="size-5" person={s.owner} />
										<span className="truncate text-xs">{s.owner.name}</span>
									</div>
								</TableCell>
								<TableCell className="hidden text-xs sm:table-cell">
									{s.plan} · {usd(s.amountCents)}
								</TableCell>
								<TableCell className="hidden text-muted-foreground text-xs sm:table-cell">
									<StaffTime
										date={s.nextPaymentAt}
										dateOnly
										empty=""
										relative={false}
									/>
								</TableCell>
								<TableCell className="text-right">
									<ServerStatusBadge status={s.status} />
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
			<InfiniteEnd
				count={items.length}
				nextHref={next}
				noun="servers"
				query={list}
				skeletonClassName="h-12 rounded-lg"
			/>
		</div>
	);
}
