import type { SharedPreset as Shared } from "@hype/contracts/tf2-creations/index";
import type { Metadata } from "next";

import { SharedGone } from "@/components/inventory/shared-loadout/shared-gone";
import { SharedPreset } from "@/components/inventory/shared-loadout/shared-preset";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { presetHref } from "@/components/tf2/loadouts/loadout-payload";
import { apiGetOrNull } from "@/lib/api";
import { countOf } from "@/lib/og/text";
import { pageMetadata } from "@/lib/seo";
import { PRESETS_API_PATH } from "@/lib/tf2/presets";

interface Props {
	params: Promise<{ slug: string }>;
}

/** Null for one its player no longer shares. */
const presetOf = (slug: string) =>
	apiGetOrNull<Shared["Detail"]>(
		`${PRESETS_API_PATH}/${encodeURIComponent(slug)}`
	);

const lead = ({ payload }: Shared["Detail"]) =>
	`TF2 loadouts for ${countOf(payload.loadouts.length, "class", "classes")}.`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { slug } = await params;
	const preset = await presetOf(slug);
	return pageMetadata({
		description: preset
			? `${lead(preset)} See them in 3D and wear them on Titan servers for free.`
			: "This TF2 preset is no longer shared.",
		image: null,
		noindex: true,
		path: presetHref(slug),
		title: preset?.name ?? "TF2 preset",
	});
}

/** Every class of a preset in one link (#2031). */
export default async function SharedPresetPage({ params }: Props) {
	const { slug } = await params;
	const preset = await presetOf(slug);
	return (
		<PageContainer>
			{preset ? (
				<>
					<PageHeader description={lead(preset)} title={preset.name} />
					<SharedPreset key={slug} preset={preset} />
				</>
			) : (
				<>
					<PageHeader title="TF2 preset" />
					<SharedGone what="preset" />
				</>
			)}
		</PageContainer>
	);
}
