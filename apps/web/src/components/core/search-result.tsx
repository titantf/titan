import { AvatarFallback } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import type { SearchSection } from "@/components/core/types";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";

type SearchItem = SearchSection["items"][number];

const PROFILE_HREF = /^\/u\/(\d{17})$/;
/** The SteamID64 of a player result; undefined for a server or a page. */
const playerOf = (item: SearchItem) => PROFILE_HREF.exec(item.href)?.[1];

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
	const steamId = playerOf(item);
	return (
		<>
			{item.image === undefined ? null : (
				<PlayerPicture
					className={cn("size-7", avatarClassName)}
					// A server's picture is in the same circle, with its first letter.
					fallback={
						steamId ? undefined : (
							<AvatarFallback>
								{item.title.slice(0, 1).toUpperCase()}
							</AvatarFallback>
						)
					}
					player={{ avatar: item.image, name: item.title, steamId }}
				/>
			)}
			<span className="min-w-0">
				<span className="flex min-w-0 items-center gap-1.5">
					<PlayerName
						className={cn("block truncate", titleClassName)}
						tags={item.tags}
					>
						{item.title}
					</PlayerName>
					<PlayerLevel steamId={steamId} />
				</span>
				{item.description ? (
					<span className="block truncate font-mono text-muted-foreground text-xs">
						{item.description}
					</span>
				) : null}
			</span>
		</>
	);
}
