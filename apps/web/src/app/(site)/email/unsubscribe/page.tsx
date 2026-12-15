import type { Metadata } from "next";

import { PageContainer, PageHeader } from "@/components/site/page-header";

import { UnsubscribeForm } from "./unsubscribe-form";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Unsubscribe",
};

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
