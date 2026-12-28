import { PetdexSkeleton } from "@/components/pets/petdex/petdex-skeleton";
import { PageContainer, PageHeader } from "@/components/site/page-header";

import { PETDEX_ABOUT } from "./about";

/**
 * The Petdex while it loads: the real header over the skeleton of its list. In
 * its own route group, so a species page keeps its real status.
 */
export default function PetdexLoading() {
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader description={PETDEX_ABOUT} title="Petdex" />
			<PetdexSkeleton />
		</PageContainer>
	);
}
