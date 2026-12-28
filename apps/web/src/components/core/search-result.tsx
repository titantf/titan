import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowLeftRightIcon,
	AwardIcon,
	BookOpenIcon,
	BotIcon,
	CalendarIcon,
	CastleIcon,
	CircleHelpIcon,
	CrosshairIcon,
	FileTextIcon,
	GhostIcon,
	GiftIcon,
	HammerIcon,
	LifeBuoyIcon,
	type LucideIcon,
	MapIcon,
	MedalIcon,
	MegaphoneIcon,
	MessageSquareIcon,
	MessagesSquareIcon,
	PackageIcon,
	PawPrintIcon,
	ScrollIcon,
	SearchIcon,
	ServerIcon,
	Settings2Icon,
	StoreIcon,
	TagIcon,
	TerminalIcon,
	VoteIcon,
} from "lucide-react";

import { PlayerName } from "@/components/flair/player-name";
import { ItemTile } from "@/components/items/item-tile";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerBadges } from "@/components/player/row-badges";
import type { FoundItem } from "@/lib/site-results";

/** For a result without a picture, by the key of its group. */
const GROUP_ICONS: Record<string, LucideIcon> = {
	achievements: AwardIcon,
	activity: MessageSquareIcon,
	"battle-passes": MedalIcon,
	blog: MegaphoneIcon,
	bosses: GhostIcon,
	campaigns: ScrollIcon,
	commands: TerminalIcon,
	docs: BookOpenIcon,
	events: CalendarIcon,
	forum: MessagesSquareIcon,
	giveaways: GiftIcon,
	guilds: CastleIcon,
	help: CircleHelpIcon,
	items: PackageIcon,
	maps: MapIcon,
	market: StoreIcon,
	missions: BotIcon,
	pages: FileTextIcon,
	patches: MegaphoneIcon,
	pets: PawPrintIcon,
	servers: ServerIcon,
	settings: Settings2Icon,
	"support-topics": LifeBuoyIcon,
	titles: TagIcon,
	trades: ArrowLeftRightIcon,
	votes: VoteIcon,
	weapons: CrosshairIcon,
	workshop: HammerIcon,
};
/** Pictures with nothing behind them: shown whole, not cut to the square. */
const WHOLE_PICTURE = new Set(["guilds"]);
/** A name and where it is: both fit on one line. */
const ONE_LINE = new Set(["pages", "settings"]);

const PROFILE_HREF = /^\/u\/(\d{17})$/;
/** The SteamID64 of a player result. */
const playerOf = (item: FoundItem) => PROFILE_HREF.exec(item.href)?.[1];

function ThingPicture({
	className,
	group,
	item,
}: {
	className?: string;
	group: string;
	item: FoundItem;
}) {
	const Icon = item.icon ?? GROUP_ICONS[group] ?? SearchIcon;
	if (item.item) {
		// The row says what it is and opens its page, so there is no card.
		return (
			<ItemTile
				beside="name"
				className={className}
				item={{
					...item.item,
					image: item.image,
					itemId: item.id,
					name: item.title,
				}}
				preview={false}
				size={28}
				tooltip={false}
			/>
		);
	}
	if (!item.image) {
		return (
			<span
				className={cn(
					"flex size-7 shrink-0 items-center justify-center text-muted-foreground",
					className
				)}
			>
				<Icon className="size-[18px]" />
			</span>
		);
	}
	return (
		<Avatar className={cn("size-7 rounded-md after:rounded-md", className)}>
			<AvatarImage
				alt=""
				className={cn(
					"rounded-md",
					WHOLE_PICTURE.has(group) && "object-contain"
				)}
				src={item.image}
			/>
			<AvatarFallback className="rounded-md">
				<Icon className="size-4" />
			</AvatarFallback>
		</Avatar>
	);
}

/**
 * One site search result: its picture or icon, its name (a player's with
 * their flair and level) and the line under it. The /search page and the
 * search menu both draw their rows with it.
 */
export function SearchResultBody({
	group,
	item,
	pictureClassName,
	titleClassName,
}: {
	/** The key of the group it is in. */
	group: string;
	item: FoundItem;
	pictureClassName?: string;
	titleClassName?: string;
}) {
	if (group !== "players") {
		return (
			<>
				<ThingPicture className={pictureClassName} group={group} item={item} />
				<span
					className={cn(
						"min-w-0 flex-1",
						ONE_LINE.has(group) && "flex items-center justify-between gap-3"
					)}
				>
					<span className={cn("block truncate", titleClassName)}>
						{item.title}
					</span>
					{item.description ? (
						<span
							className={cn(
								"block truncate text-muted-foreground text-xs",
								ONE_LINE.has(group) && "max-w-[45%] shrink-0"
							)}
						>
							{item.description}
						</span>
					) : null}
				</span>
			</>
		);
	}
	const steamId = playerOf(item);
	return (
		<>
			<PlayerPicture
				className={cn("size-7", pictureClassName)}
				player={{ avatar: item.image, name: item.title, steamId }}
			/>
			<span className="min-w-0">
				<span className="flex min-w-0 items-center gap-1.5">
					<PlayerName
						className={cn("block truncate", titleClassName)}
						tags={item.tags}
					>
						{item.title}
					</PlayerName>
					<PlayerBadges steamId={steamId} />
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
