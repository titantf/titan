import type {
	Person,
	SponsoredServer,
	StartupMeta,
} from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminRole } from "@/components/admin/require-role";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { PersonChip } from "@/components/support/person-chip";
import { load } from "@/components/support/server-api";
import { ServerEditForm } from "@/components/support/server-edit-form";
import { StaffDenied } from "@/components/support/staff-denied";
import { ServerStatusBadge } from "@/components/support/status-badge";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = { title: "Edit sponsored server" };

export default async function EditServerPage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const { number } = await params;
	await requireAdminRole("root", `/admin/support/servers/${number}`);
	const n = Number.parseInt(number, 10);
	if (!(n > 0)) {
		notFound();
	}
	const [res, meta] = await Promise.all([
		load<{ server: SponsoredServer; owner: Person; nextCycleAt: string }>(
			`/api/support/admin/startups/servers/${n}`
		),
		// Regions only; the live prices in it may be down (#672).
		apiGet<StartupMeta>("/api/support/startups/meta").catch(() => null),
	]);
	if (!res.ok && res.status === 404) {
		notFound();
	}
	return (
		<PageContainer>
			<Link
				className={buttonVariants({
					className: "mb-3 -ml-2",
					size: "sm",
					variant: "ghost",
				})}
				href="/admin/support/servers"
			>
				<ArrowLeftIcon /> Sponsored servers
			</Link>
			{res.ok ? (
				<>
					<PageHeader
						actions={
							<Link
								className={buttonVariants({ size: "sm", variant: "outline" })}
								href={`/servers/sponsored/servers/${n}` as Route}
							>
								<ArrowRightIcon /> Server page
							</Link>
						}
						description={
							<span className="inline-flex items-center gap-2">
								#{n} · {res.data.server.gamemode}
								<ServerStatusBadge status={res.data.server.status} />
							</span>
						}
						title={res.data.server.hostname || "???"}
					/>
					<div className="mb-6">
						<PersonChip person={res.data.owner} />
					</div>
					<ServerEditForm
						nextCycleAt={res.data.nextCycleAt}
						regions={meta?.regions ?? [res.data.server.region]}
						server={res.data.server}
					/>
				</>
			) : (
				<StaffDenied status={res.status} />
			)}
		</PageContainer>
	);
}
