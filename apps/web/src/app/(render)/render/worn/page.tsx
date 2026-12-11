import type { Metadata } from "next";
import { notFound } from "next/navigation";

import type { WornModels } from "@/components/worn-look/look";
import {
	parseRenderRequest,
	parseView,
} from "@/components/worn-look/render-params";
import {
	SAMPLE_EFFECTS,
	sampleLook,
} from "@/components/worn-look/sample-looks";
import { WornRender } from "@/components/worn-look/worn-render";
import type { TfClass } from "@/lib/class-avatar";
import { TF_CLASSES } from "@/lib/class-avatar";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Worn look render",
};

type Query = Record<string, string | string[] | undefined>;

/** `?sample=<class>&team=blu&fx=13`: a sample look, in development only. */
function devSample(query: Query): WornModels | null {
	if (process.env.NODE_ENV === "production") {
		return null;
	}
	const tfClass = TF_CLASSES.find((c) => c === query.sample) as
		| TfClass
		| undefined;
	if (!tfClass) {
		return null;
	}
	const effect = SAMPLE_EFFECTS.find((e) => String(e.id) === query.fx)?.id;
	return sampleLook(
		tfClass,
		query.team === "blu" ? "blu" : "red",
		true,
		effect
	);
}

/**
 * /render/worn: one worn look on a transparent or team coloured square, with
 * no site layout, for the render worker that makes the avatar pictures.
 * Query: see parseRenderRequest. A request that is not in that shape is 404.
 */
export default async function WornRenderPage({
	searchParams,
}: {
	searchParams: Promise<Query>;
}) {
	const query = await searchParams;
	const request = parseRenderRequest(query);
	const sample = request ? null : devSample(query);
	if (!(request || sample)) {
		notFound();
	}
	return (
		<WornRender
			background={
				request?.background ?? (query.bg === "team" ? "team" : "transparent")
			}
			request={request}
			sample={sample}
			view={
				request?.view ??
				parseView(typeof query.view === "string" ? query.view : undefined)
			}
		/>
	);
}
