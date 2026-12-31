import type { Metadata } from "next";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { sectionImage } from "@/lib/og/sections";
import { privateMetadata } from "@/lib/seo";
import { UnsubscribeForm } from "./unsubscribe-form";

export const metadata: Metadata = privateMetadata({
	description: "Choose which emails titan.tf sends you, or stop them all.",
	image: sectionImage("support"),
	path: "/email/unsubscribe",
	title: "Unsubscribe",
});

/** The footer link of optional emails: `/email/unsubscribe?t=<signed token>`. */
export default async function UnsubscribePage({
	searchParams,
}: {
	searchParams: Promise<{ t?: string | string[] }>;
}) {
	const { t } = await searchParams;
	return (
		<PageContainer className="max-w-xl">
			<PageHeader title="Email preferences" />
			<UnsubscribeForm token={typeof t === "string" ? t : ""} />
		</PageContainer>
	);
}
