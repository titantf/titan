import type { LfgTagsResponse } from "@hype/contracts/chat";
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "@hype/ui/components/breadcrumb";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LfgForm } from "@/components/chat/lfg-form";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "New party" };

export default async function NewPartyPage() {
	const me = await getMe();
	if (!me) {
		redirect("/login?callbackURL=/lfg/new");
	}
	const options = await apiGetForPage<LfgTagsResponse>("/api/chat/lfg/tags");
	return (
		<PageContainer className="max-w-3xl">
			<Breadcrumb className="mb-3">
				<BreadcrumbList>
					<BreadcrumbItem>
						<BreadcrumbLink render={<Link href="/lfg" />}>
							Parties
						</BreadcrumbLink>
					</BreadcrumbItem>
					<BreadcrumbSeparator />
					<BreadcrumbItem>
						<BreadcrumbPage>New party</BreadcrumbPage>
					</BreadcrumbItem>
				</BreadcrumbList>
			</Breadcrumb>
			<PageHeader
				description="Find players to team up with on the servers."
				title="New party"
			/>
			<LfgForm options={options} />
		</PageContainer>
	);
}
