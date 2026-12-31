import type { SponsoredServerPanel } from "@hype/contracts/sponsored-server-panel";
import { buttonVariants } from "@hype/ui/components/button";
import { PlayIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ViewerDate } from "@/components/core/viewer-date";
import { JoinLink } from "@/components/servers/join-link";
import { SponsoredPanel } from "@/components/servers/sponsored/sponsored-panel";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RootAccessBar } from "@/components/site/root-access-bar";
import { SignInRequired } from "@/components/site/sign-in-required";
import { load } from "@/components/support/server-api";
import { NOINDEX } from "@/lib/seo";
import { steamConnectUrl } from "@/lib/steam-connect";

export const metadata: Metadata = {
	...NOINDEX,
	title: "Manage your sponsored server",
};

export default async function ManageSponsoredServerPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const res = await load<SponsoredServerPanel>(
		`/api/servers/sponsored/${encodeURIComponent(id)}`
	);
	if (!res.ok && res.status === 404) {
		notFound();
	}
	const asRoot = res.ok && res.data.role === "root";
	const back = (
		<BackLink
			className="mb-3"
			href={asRoot ? "/admin/servers" : "/servers/sponsored/servers"}
		>
			{asRoot ? "Game servers" : "My servers"}
		</BackLink>
	);
	if (!res.ok) {
		return (
			<PageContainer>
				{back}
				<SignInRequired description="Sign in with Steam to manage this server." />
			</PageContainer>
		);
	}
	const { address, name, owner, paidUntil } = res.data;
	return (
		<PageContainer>
			{back}
			{asRoot ? <RootAccessBar owner={owner} /> : null}
			<PageHeader
				actions={
					<JoinLink
						className={buttonVariants({ size: "sm", variant: "outline" })}
						href={steamConnectUrl(address)}
					>
						<PlayIcon /> Connect
					</JoinLink>
				}
				description={
					<span className="inline-flex flex-wrap items-center gap-x-2">
						<span className="font-mono">{address}</span>
						{paidUntil ? (
							<span>
								Paid until <ViewerDate at={paidUntil} />
							</span>
						) : null}
					</span>
				}
				title={name}
			/>
			<SponsoredPanel initial={res.data} />
		</PageContainer>
	);
}
