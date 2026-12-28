import { PageContainer, PageHeader } from "@/components/site/page-header";
import { WeapondexSkeleton } from "@/components/weapons/weapondex/weapondex-skeleton";

import { WEAPONDEX_ABOUT } from "./about";

/**
 * The Weapondex while it loads: the real header over the skeleton of its list.
 * In its own route group, so the page of a weapon keeps its real status.
 */
export default function WeapondexLoading() {
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader description={WEAPONDEX_ABOUT} title="Weapondex" />
			<WeapondexSkeleton />
		</PageContainer>
	);
}
