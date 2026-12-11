// Design preview of the 3D worn look with SAMPLE looks. Needs TF2_ASSETS_DIR
// (the converted models, never in the repo). Development only: 404 in
// production.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageContainer } from "@/components/site/page-header";
import { WornLookStage } from "@/components/worn-look/worn-look-stage";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Worn look preview",
};

export default function WornLookPreview() {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	return (
		<PageContainer className="max-w-5xl space-y-4">
			<h1 className="font-display text-2xl font-bold">Worn look, live 3D</h1>
			<div data-shot="stage">
				<WornLookStage />
			</div>
		</PageContainer>
	);
}
