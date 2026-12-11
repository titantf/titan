import type {
	Person,
	SponsoredServer,
	StartupMeta,
} from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import { ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { PersonChip } from "@/components/support/person-chip";
import { load } from "@/components/support/server-api";
import { ServerEditForm } from "@/components/support/server-edit-form";
import { StaffDenied } from "@/components/support/staff-denied";
import { ServerStatusBadge } from "@/components/support/status-badge";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = { title: "Edit Sponsored Server" };

export default async function EditServerPage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const n = Number.parseInt((await params).number, 10);
	if (!(n > 0)) {
		notFound();
	}
	const [res, meta] = await Promise.all([
		load<{ server: SponsoredServer; owner: Person; cycleSeconds: number }>(
			`/api/support/admin/startups/servers/${n}`
		),
		apiGet<StartupMeta>("/api/support/startups/meta"),
	]);
	if (!res.ok && res.status === 404) {
		notFound();
	}
	return (
		<PageContainer className="max-w-3xl">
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
								href={`/startups/servers/${n}` as Route}
							>
								<ExternalLinkIcon /> Server page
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
						cycleSeconds={res.data.cycleSeconds}
						regions={meta.regions}
						server={res.data.server}
					/>
				</>
			) : (
				<StaffDenied status={res.status} />
			)}
		</PageContainer>
	);
}
