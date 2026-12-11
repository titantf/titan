import type { Metadata } from "next";

import { GradientView } from "@/components/gradient/gradient-view";
import {
	findGradient,
	GRADIENT_DESCRIPTION,
	GRADIENT_PARAM,
	randomGradient,
} from "@/lib/gradients/gradients";

interface Props {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The `?g=` value of the request, the first one when it is repeated. */
async function requested(searchParams: Props["searchParams"]) {
	const value = (await searchParams)[GRADIENT_PARAM];
	return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const shared = findGradient(await requested(searchParams));
	return {
		description: GRADIENT_DESCRIPTION,
		title: shared ? `${shared.name} gradient` : "Gradient",
	};
}

/**
 * The legacy gradient.php easter egg: a random named gradient over the whole
 * window with its CSS to copy. No nav entry, like on the old site; the
 * address is the way in. Reading the search params makes the page render
 * per request, so every visit draws a new gradient.
 */
export default async function GradientPage({ searchParams }: Props) {
	const value = await requested(searchParams);
	const shared = findGradient(value);
	const gradient = shared ?? randomGradient();
	return (
		<GradientView
			initialSlug={gradient.slug}
			missing={value && !shared ? value : undefined}
		/>
	);
}
