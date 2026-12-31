// Contract Designer: design a paid contract for other players (Workshop).
// `?from=<id>` starts from a copy of an existing contract (Duplicate).
import type {
	PlayerContractDetail,
	PlayerContractOptions,
} from "@hype/contracts/player-contracts";
import type { Metadata } from "next";

import { ContractDesigner } from "@/components/player-contracts/designer/designer";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGet, apiGetOrNull } from "@/lib/api";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = privateMetadata({
	description:
		"Design a workshop contract, pay its rewards up front and let other players complete it.",
	path: "/workshop/contracts/new",
	title: "Contract Designer",
});

const OBJECT_ID = /^[a-f0-9]{24}$/i;

export default async function ContractDesignerPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const { from } = await searchParams;
	const fromId = typeof from === "string" && OBJECT_ID.test(from) ? from : null;
	const me = await getMe();
	if (!me?.profile) {
		return (
			<PageContainer className="max-w-4xl">
				<SignInRequired
					callbackURL={
						fromId
							? `/workshop/contracts/new?from=${fromId}`
							: "/workshop/contracts/new"
					}
					description="Sign in with Steam to design a workshop contract."
				/>
			</PageContainer>
		);
	}
	const [options, source] = await Promise.all([
		apiGet<PlayerContractOptions>("/api/player-contracts/options"),
		fromId
			? apiGetOrNull<PlayerContractDetail>(`/api/player-contracts/${fromId}`)
			: null,
	]);
	return (
		<PageContainer className="max-w-7xl">
			<BackLink href="/workshop/contracts">Workshop contracts</BackLink>
			<PageHeader
				description="Pick what players must do, pay the rewards up front, and your contract goes on the board. Players take it in game and are paid from your escrow."
				title="Workshop contract designer"
			/>
			<ContractDesigner
				author={{
					avatar: me.profile.avatar,
					name: me.profile.name,
					steamId: me.profile.steamId,
				}}
				from={source}
				options={options}
			/>
		</PageContainer>
	);
}
