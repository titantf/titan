import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import type { Metadata } from "next";

import { ChemistryPage } from "@/components/chemistry/chemistry-page";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = privateMetadata({
	description:
		"Feed a Chemistry Set the copies it asks for and get that item back in Holy, Divine, Grand or Sacred.",
	path: "/chemistry",
	title: "Chemistry",
});

export default async function Page() {
	const me = await getMe();
	return (
		<PageContainer>
			<PageHeader
				description={`Feed a set ${CHEMISTRY_RULES.copiesNeeded.Holy} copies of the item it names and get that item back in Holy, Divine, Grand or Sacred.`}
				title="Chemistry"
			/>
			{me ? (
				<ChemistryPage />
			) : (
				<SignInRequired
					callbackURL="/chemistry"
					description="Sign in to run your Chemistry Sets."
				/>
			)}
		</PageContainer>
	);
}
