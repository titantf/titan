import { TablePageSkeleton } from "@/components/chat/page-skeletons";
import { PageContainer } from "@/components/site/page-header";

export default function LfgLoading() {
	return (
		<PageContainer>
			<TablePageSkeleton />
		</PageContainer>
	);
}
