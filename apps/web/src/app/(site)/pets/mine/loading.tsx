import { MyPetsSkeleton } from "@/components/pets/mine/my-pets-skeleton";
import { PageContainer, PageHeader } from "@/components/site/page-header";

import { MY_PETS_ABOUT } from "./about";

/** My pets while it loads: the real header over the skeleton of its list. */
export default function MyPetsLoading() {
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader description={MY_PETS_ABOUT} title="My pets" />
			<MyPetsSkeleton />
		</PageContainer>
	);
}
