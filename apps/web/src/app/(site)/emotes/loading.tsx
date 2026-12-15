import { EMOTE_SORT_OPTIONS } from "@hype/contracts/chat-lists";

import { TablePageSkeleton } from "@/components/chat/page-skeletons";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { PageContainer } from "@/components/site/page-header";

export default function EmotesLoading() {
	return (
		<PageContainer>
			<TablePageSkeleton
				columns={["Submitter", "Emote", "Favourites", "Created"]}
				description="Use them anywhere as :name: in chat, posts and the forum."
				id="emotes"
				label="Loading the emotes"
				title="Emotes"
				toolbar={
					<ListToolbar
						search={
							<ListSearch
								label="Search emotes"
								placeholder="Search emotes by name, description or submitter"
							/>
						}
					>
						<ListSort
							defaultValue="popular"
							options={EMOTE_SORT_OPTIONS}
							value="popular"
						/>
					</ListToolbar>
				}
			/>
		</PageContainer>
	);
}
