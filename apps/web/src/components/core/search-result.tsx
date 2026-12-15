import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";

import { PlayerName } from "@/components/flair/player-name";
import { smallAvatar } from "@/lib/avatar";
import type { SearchSection } from "./types";

type SearchItem = SearchSection["items"][number];

/**
 * One site search result: the picture (players, servers), the name with its
 * flair and the line under it. The /search page and the search palette both
 * draw their rows with it.
 */
export function SearchResultBody({
	item,
	avatarClassName,
	titleClassName,
}: {
	item: SearchItem;
	avatarClassName?: string;
	titleClassName?: string;
}) {
	return (
		<>
			{item.image === undefined ? null : (
				<Avatar className={cn("size-7", avatarClassName)}>
					<AvatarImage alt="" src={smallAvatar(item.image)} />
					<AvatarFallback>
						{item.title.slice(0, 1).toUpperCase()}
					</AvatarFallback>
				</Avatar>
			)}
			<span className="min-w-0">
				<PlayerName
					className={cn("block truncate", titleClassName)}
					tags={item.tags}
				>
					{item.title}
				</PlayerName>
				{item.description ? (
					<span className="block truncate font-mono text-muted-foreground text-xs">
						{item.description}
					</span>
				) : null}
			</span>
		</>
	);
}
