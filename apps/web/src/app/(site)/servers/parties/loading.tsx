import { LFG_SORT_OPTIONS } from "@hype/contracts/chat-lists";

import { TablePageSkeleton } from "@/components/chat/page-skeletons";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { PageContainer } from "@/components/site/page-header";

export default function LfgLoading() {
	return (
		<PageContainer>
			<TablePageSkeleton
				columns={[
					"",
					"Voice",
					"Players",
					"Title",
					"Leader",
					"Tags",
					"Description",
				]}
				description="Parties created in the last 6 hours. Join by adding the leader as a friend on Steam."
				id="lfg"
				label="Loading the parties"
				title="Parties"
				toolbar={
					<ListToolbar
						search={
							<ListSearch
								label="Search parties"
								placeholder="Search by title, game mode or leader name"
							/>
						}
					>
						<ListSort
							defaultValue="newest"
							options={LFG_SORT_OPTIONS}
							value="newest"
						/>
					</ListToolbar>
				}
			/>
		</PageContainer>
	);
}
