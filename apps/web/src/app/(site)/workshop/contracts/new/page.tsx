// Contract Designer: design a paid job for other players (Workshop).
import type { PlayerContractOptions } from "@hype/contracts/player-contracts";
import type { Metadata } from "next";

import { ContractDesigner } from "@/components/player-contracts/designer/designer";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGet } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Design a contract, pay its rewards up front and let other players complete it.",
	title: "Contract Designer",
};

export default async function ContractDesignerPage() {
	const me = await getMe();
	if (!me?.profile) {
		return (
			<PageContainer className="max-w-4xl">
				<SignInRequired
					callbackURL="/workshop/contracts/new"
					description="Sign in with Steam to design a job."
				/>
			</PageContainer>
		);
	}
	const options = await apiGet<PlayerContractOptions>(
		"/api/player-contracts/options"
	);
	return (
		<PageContainer className="max-w-7xl">
			<BackLink href="/workshop/contracts">Player Jobs</BackLink>
			<PageHeader
				description="Pick what players must do, pay the rewards up front, and your job goes on the board. Players take it in game and are paid from your escrow."
				title="Contract Designer"
			/>
			<ContractDesigner
				author={{
					avatar: me.profile.avatar,
					name: me.profile.name,
					steamId: me.profile.steamId,
				}}
				options={options}
			/>
		</PageContainer>
	);
}
