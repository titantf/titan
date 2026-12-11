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
import type { Metadata, Route } from "next";
import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { usd } from "@/components/support/format";
import { PageLinks, pageParam } from "@/components/support/page-links";
import { PersonAvatar } from "@/components/support/person-chip";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";
import { ServerStatusBadge } from "@/components/support/status-badge";
import { formatUtcDate } from "@/lib/utc";

export const metadata: Metadata = { title: "Sponsored Servers" };

export default async function AdminServersPage({
	searchParams,
}: {
	searchParams: Promise<{ page?: string }>;
}) {
	const page = pageParam((await searchParams).page);
	const res = await load<
		PageResult<SponsoredServer & { owner: Person; live: LiveStatus | null }>
	>("/api/support/admin/startups/orders", { limit: 50, page });
	return (
		<PageContainer>
			<PageHeader
				description="Every sponsored server order (site owner only)."
				title="Sponsored Servers"
			/>
			{res.ok && res.data.items.length === 0 ? (
				<p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground text-sm">
					There are no sponsored server orders yet.
				</p>
			) : null}
			{res.ok && res.data.items.length > 0 ? (
				<div className="space-y-3">
					<div className="overflow-hidden rounded-lg border">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="w-16">#</TableHead>
									<TableHead>Server</TableHead>
									<TableHead className="hidden md:table-cell">
										Sponsor
									</TableHead>
									<TableHead className="hidden sm:table-cell">Plan</TableHead>
									<TableHead className="hidden sm:table-cell">
										Next payment
									</TableHead>
									<TableHead className="text-right">Status</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{res.data.items.map((s) => (
									<TableRow key={s.id}>
										<TableCell className="font-mono text-xs">
											#{s.number}
										</TableCell>
										<TableCell className="max-w-0">
											<Link
												className="block truncate font-medium hover:underline"
												href={`/admin/support/servers/${s.number}` as Route}
											>
												{s.gamemode}
											</Link>
											<span className="text-muted-foreground text-xs">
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
											{formatUtcDate(s.nextPaymentAt)}
										</TableCell>
										<TableCell className="text-right">
											<ServerStatusBadge status={s.status} />
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</div>
					<PageLinks
						page={res.data.page}
						pages={res.data.pages}
						pathname="/admin/support/servers"
					/>
				</div>
			) : null}
			{res.ok ? null : <StaffDenied status={res.status} />}
		</PageContainer>
	);
}
