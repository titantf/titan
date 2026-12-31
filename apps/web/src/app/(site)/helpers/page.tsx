import type { HelpersOverview } from "@hype/contracts/helpers";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import type { UserHit } from "@/components/core/types";
import { HelpersView } from "@/components/helpers/helpers-view";
import { apiGetOrNull } from "@/lib/api";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description:
		"Say who helped you when you were new, and see your own helper level.",
	path: "/helpers",
	title: "Helpers",
});

export default async function HelpersPage() {
	const data =
		await apiGetOrNull<HelpersOverview<UserHit>>("/api/core/helpers");
	if (!data) {
		redirect("/login?callbackURL=/helpers");
	}
	return <HelpersView initial={data} />;
}
