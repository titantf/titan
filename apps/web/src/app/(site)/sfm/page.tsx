import type { Metadata } from "next";
import { Suspense } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { EasySfmLazy } from "@/components/tf2/sfm/easy-sfm-lazy";
import { SfmWaiting } from "@/components/tf2/sfm/sfm-waiting";
import { ValveNotice } from "@/components/tf2/valve-notice";

export const metadata: Metadata = {
	description:
		"Film a TF2 merc in a few taps: pick a set, a class, a taunt and a look, then render a poster, GIF or clip.",
	title: "Easy SFM",
};

// Works signed out: the film is made and saved in the browser.
export default function EasySfmPage() {
	return (
		<PageContainer>
			<PageHeader title="Easy SFM" />
			<Suspense fallback={<SfmWaiting />}>
				<EasySfmLazy />
			</Suspense>
			<ValveNotice />
		</PageContainer>
	);
}
