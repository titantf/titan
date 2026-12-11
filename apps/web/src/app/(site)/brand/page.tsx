import type { Metadata } from "next";

import { BrandKit } from "@/components/brand-kit/brand-kit";
import { PageContainer } from "@/components/site/page-header";

export const metadata: Metadata = {
	description:
		"The titan.tf logo, icons, colours, type and wallpapers. Free to download for videos, streams, fan art and press.",
	title: "Brand kit",
};

export default function BrandPage() {
	return (
		<PageContainer className="space-y-14 md:space-y-20">
			<BrandKit />
		</PageContainer>
	);
}
