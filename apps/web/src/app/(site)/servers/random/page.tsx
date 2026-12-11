import type { Metadata } from "next";

import { RandomJoin } from "@/components/servers/random-join";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = {
	description: "Automatically connect to a random server on an interval.",
	title: "Random server",
};

export default function RandomServerPage() {
	return (
		<PageContainer className="max-w-2xl">
			<PageHeader
				description="Automatically connect to a random server on an interval. Keep this tab open."
				title="Random server"
			/>
			<RandomJoin />
		</PageContainer>
	);
}
