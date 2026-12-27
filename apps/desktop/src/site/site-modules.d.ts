// The parts of packages/site the launcher imports (`@hype/site/`, see
// vite.config.ts), as the launcher's type check sees them: it checks the
// launcher's files, and the website's are checked with the website (`@/`
// means its own folders there). answer.test.ts holds these to the real ones.

declare module "@hype/site/components/core/currency-words" {
	export interface CurrencyPart {
		currency:
			| "battlepass-xp"
			| "credits"
			| "gems"
			| "luckycoins"
			| "tickets"
			| "xp";
		figure: string;
		words: string;
	}

	export function splitCurrency(text: string): (CurrencyPart | string)[];
}

declare module "@hype/site/components/flair/flair-owner" {
	export function othersOffRule(
		viewerSteamId: string | null | undefined
	): string;
}

declare module "@hype/site/components/items/plain-tile" {
	import type { ItemCopyView } from "@hype/contracts/item-copy";
	import type { ComponentType } from "react";

	/** ItemCardProps of packages/site/src/lib/item-slots.ts. */
	export interface PlainTileItem extends ItemCopyView {
		colouredName?: string;
		count?: number;
		fn: string;
		href: string;
		id: string;
		image: string;
		name: string;
		quality: string;
		type: string;
	}

	export const PlainTile: ComponentType<{
		item: PlainTileItem;
		picture?: boolean;
		size: number;
	}>;
}

declare module "@hype/site/components/name-tags/tagged-name" {
	import type { NameTag } from "@hype/contracts/name-tags";
	import type { ComponentType } from "react";

	export const NameTagText: ComponentType<{
		className?: string;
		tag: NameTag;
	}>;
}

declare module "@hype/site/components/player/player-picture" {
	import type { TitanLook } from "@hype/contracts/avatar-look";
	import type { FlairLoadout } from "@hype/contracts/flair-catalog";
	import type { ComponentType, ReactNode } from "react";

	export interface PicturePlayer {
		avatar?: string | null;
		flair?: FlairLoadout | null;
		look?: TitanLook | null;
		name: string;
		steamId?: string | null;
	}

	export const PlayerPicture: ComponentType<{
		className?: string;
		fallback?: ReactNode;
		player: PicturePlayer;
	}>;
}

declare module "@hype/site/components/social/feed" {
	import type { FeedChoice } from "@hype/contracts/feed-kinds";
	import type { ComponentType } from "react";

	export const ActivityFeed: ComponentType<{
		author?: string;
		composer?: ComponentType;
		initialFilter?: string;
		initialScope?: string;
		savedFilter?: FeedChoice;
		showComposer?: boolean;
		showScope?: boolean;
	}>;
}

declare module "@hype/site/components/social/player-marks" {
	import type { PlayerMarkFields } from "@hype/contracts/player-marks";
	import type { ComponentType } from "react";

	export const PlayerMarks: ComponentType<{
		guildClassName?: string;
		icon?: boolean;
		link?: boolean;
		player: PlayerMarkFields;
	}>;
}

declare module "@hype/site/components/social/profile-hover" {
	import type { AnchorHTMLAttributes, ComponentType, ReactNode } from "react";

	export const PlayerLink: ComponentType<
		Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
			children: ReactNode;
			steamId: string;
		}
	>;
	export const ProfileHoverCard: ComponentType;
}

declare module "@hype/site/components/social/role-mark" {
	import type { RoleMarkKind, StaffBadge } from "@hype/contracts/role-marks";
	import type { ComponentType } from "react";

	type MarkBadge = StaffBadge | { kind: StaffBadge };

	interface RoleMarkPlayer {
		badge?: MarkBadge | null;
		plus?: boolean;
	}

	export const RoleMark: ComponentType<{
		className?: string;
		kind: RoleMarkKind;
		tip?: string;
	}>;
	export const RoleMarks: ComponentType<{
		className?: string;
		player: RoleMarkPlayer | null | undefined;
	}>;
}

declare module "@hype/site/components/site/nav-row" {
	import type { LucideIcon } from "lucide-react";
	import type { ComponentType, ReactNode } from "react";

	export type Mode = "rail" | "drawer";
	export const FOCUS: string;
	export const ICON_BOX: string;
	export function rowClass(mode: Mode, small?: boolean): string;
	export function pageTone(open: boolean): string;
	export const PageDot: ComponentType<{ nested: boolean; open: boolean }>;
	export function countWords(
		count: number,
		claim?: boolean,
		why?: readonly string[]
	): string;
	export const RowCount: ComponentType<{
		claim?: boolean;
		className?: string;
		count: number;
		why?: readonly string[];
	}>;
	export const RowIcon: ComponentType<{
		active: boolean;
		badge?: number;
		bell?: boolean;
		claim?: boolean;
		icon: LucideIcon;
		mark?: ReactNode;
		small?: boolean;
		why?: readonly string[];
	}>;
}

declare module "@hype/site/components/site/place-list" {
	import type { ArrangedSection } from "@hype/contracts/nav-layout-merge";
	import type { ComponentType } from "react";

	export interface PlaceItem {
		group?: string;
		icon?: ComponentType<{ className?: string }>;
		title: string;
	}

	export interface PlaceHeading {
		id: string;
		title: string;
	}

	export interface PlaceMove {
		after: string | null;
		place: string;
	}

	export interface PlaceListProps {
		fits: (id: string, place: string) => boolean;
		headings: readonly PlaceHeading[];
		here?: string | null;
		itemOf: (id: string) => PlaceItem | undefined;
		locked: ReadonlySet<string>;
		onHide: (id: string, hidden: boolean) => void;
		onMove: (id: string, to: PlaceMove) => void;
		places: Readonly<Record<string, ArrangedSection>>;
		roomy?: boolean;
	}

	export const PlaceList: ComponentType<PlaceListProps>;
}

declare module "@hype/site/components/site/rest-off-screen" {
	import type { ComponentType } from "react";

	export const RestOffScreen: ComponentType;
}

declare module "@hype/site/components/storms/next-storm" {
	import type { StormsAnswer } from "@hype/contracts/overcharge-storm";
	import type { ComponentType, ReactNode } from "react";

	export const NextStorm: ComponentType<{
		action?: ReactNode;
		initial?: StormsAnswer | null;
		zone?: string;
	}>;
	export const STORM_ACTION: string;
}

declare module "@hype/site/components/storms/storm-banner" {
	import type { ComponentType, ReactNode } from "react";

	export const STORM_BANNER_ACTION: string;
	export const StormBanner: ComponentType<{
		action?: ReactNode;
		className?: string;
	}>;
}

declare module "@hype/site/components/tf2/hud/hud-builder" {
	import type { FontFiles } from "@hype/site/components/tf2/hud/use-font-files";
	import type { FontFile } from "@hype/site/lib/tf2/hud/font-files";
	import type { HudLayout } from "@hype/site/lib/tf2/hud/layout-file";
	import type { ComponentType, ReactNode } from "react";

	export interface FinishedHud {
		fonts: FontFiles;
		layout: HudLayout;
		shown: boolean;
	}

	export interface LastStep {
		body: (hud: FinishedHud) => ReactNode;
		name: string;
	}

	export interface OpenFont {
		file: FontFile;
		id: string;
	}

	export interface HudToOpen {
		fonts: readonly OpenFont[];
		layout: HudLayout;
	}

	export interface HudBuilderProps {
		last: LastStep;
		onOpened?: () => void;
		open?: HudToOpen;
		outdated?: string;
		saveLayout: (layout: HudLayout) => void;
		tabbed?: boolean;
		/** The website's own tools; the launcher has none. */
		tools?: (state: never) => ReactNode;
	}

	export const HudBuilder: ComponentType<HudBuilderProps>;
}

declare module "@hype/site/components/tf2/hud/preset-cards" {
	import type { HudLayout } from "@hype/site/lib/tf2/hud/layout-file";
	import type { ComponentType } from "react";

	export const HudStarts: ComponentType<{
		className?: string;
		onPick: (layout: HudLayout) => void;
	}>;
}

declare module "@hype/site/components/tf2/hud/use-font-files" {
	import type { FontFile } from "@hype/site/lib/tf2/hud/font-files";
	import type { HudLayout } from "@hype/site/lib/tf2/hud/layout-file";
	import type { FontSource } from "@hype/site/lib/tf2/hud/look";

	export interface FontUpload {
		file: Blob;
		id: string;
		name: string;
	}

	export interface FontFiles {
		add: (id: string, file: FontFile) => Promise<void>;
		files: ReadonlyMap<string, FontFile>;
		missing: (layout: HudLayout) => FontSource[];
		remove: (id: string) => void;
		uploads: (layout: HudLayout) => FontUpload[];
	}
}

declare module "@hype/site/lib/art-src" {
	export function mapSrc(url: string, width: 128 | 256 | 512 | 1024): string;
}

declare module "@hype/site/lib/calm-poll" {
	export function calmer(ms: number): number;
	export function setPollsResting(rest: boolean): void;
	export function pollsRest(): boolean;
}

declare module "@hype/site/lib/live/status-store" {
	import type { LiveScope } from "@hype/contracts/live";

	export interface LiveState {
		scopes: readonly LiveScope[];
		status: "connecting" | "fallback" | "open";
	}

	export function getLiveState(): LiveState;
	export function setLiveState(next: LiveState): void;
}

declare module "@hype/site/lib/live/cache-sync" {
	import type { LiveHint } from "@hype/contracts/live";
	import type { LiveState } from "@hype/site/lib/live/status-store";
	import type { QueryClient } from "@tanstack/react-query";

	export interface LiveCacheSync {
		hints: (hints: LiveHint[]) => void;
		resync: () => void;
		shown: () => void;
		state: (state: LiveState) => void;
	}

	export function createLiveCacheSync(
		client: QueryClient,
		isHidden: () => boolean
	): LiveCacheSync;
}

declare module "@hype/site/components/site/own-menu" {
	import type { MouseEventHandler, Provider } from "react";

	export interface OwnMenuRow {
		danger?: boolean;
		id: "copy" | "open" | "profile" | "reads" | "remove" | "report";
		label: string;
		run: () => void;
	}

	export type OwnMenu = (
		rows: () => OwnMenuRow[],
		title: string
	) => MouseEventHandler;

	export const OwnMenuProvider: Provider<OwnMenu | null>;
}

declare module "@hype/site/components/social/messages/inbox" {
	import type { ComponentType, Ref } from "react";

	export const Inbox: ComponentType<{
		activeChat: string | null;
		activePlayer: string | null;
		q: string;
		ref: Ref<HTMLElement>;
	}>;
}

declare module "@hype/site/components/social/messages/conversation" {
	import type { ComponentType } from "react";

	export const ConversationPane: ComponentType<{ steamId: string }>;
}

declare module "@hype/site/components/social/messages/conversation-parts" {
	import type { ComponentType } from "react";

	export const ConversationError: ComponentType<{
		error: unknown;
		onRetry: () => void;
	}>;
}

declare module "@hype/site/components/social/messages/message-queries" {
	export const READ_CHAT_KEY: string;
}

declare module "@hype/site/components/social/messages/groups/group-queries" {
	import type { GroupChat } from "@hype/contracts/group-chats";

	/** Its senders are AuthorSummary; the launcher only hands it on. */
	export type ChatView = GroupChat<object>;
}

declare module "@hype/site/components/social/messages/groups/group-pane" {
	import type { ChatView } from "@hype/site/components/social/messages/groups/group-queries";
	import type { ComponentType } from "react";

	export const GroupPane: ComponentType<{
		id: string | null;
		initial: ChatView | null;
		onGone?: () => void;
	}>;
	export const GroupSkeleton: ComponentType;
}

declare module "@hype/site/lib/platform" {
	export type SiteFetch = (
		path: string,
		init?: RequestInit
	) => Promise<Response>;

	export interface Platform {
		art: (path: string) => string;
		failedPicture: "hide" | "retry";
		fetch: SiteFetch;
		gifs?: boolean;
		joinServer: (connectUrl: string) => void;
		openTab?: (path: string) => void;
		openVideo: ((url: string) => void) | null;
		origin: () => string;
		pushUrl: (href: string) => void;
		serverPings?: () => Promise<Record<string, number>>;
		signIn: (url: string) => void;
		uploadProgress?: boolean;
	}

	export function platform(): Platform;
	export function setPlatform(next: Platform): void;
	export const siteArt: (path: string) => string;
	export const siteFetch: SiteFetch;
}

declare module "@hype/site/lib/tf2/hud/font-files" {
	export interface FontFile {
		bytes: Uint8Array<ArrayBuffer>;
		/** What the engine read in it. */
		info: object;
		name: string;
	}

	export function checkFontBytes(
		name: string,
		bytes: Uint8Array<ArrayBuffer>
	): FontFile | { error: string };
}

declare module "@hype/site/lib/tf2/hud/install-notes" {
	import type { HudLayout } from "@hype/site/lib/tf2/hud/layout-file";

	export function layoutNotes(layout: HudLayout): string[];
}

declare module "@hype/site/lib/tf2/hud/layout-file" {
	/** A layout of packages/tf-hud: the launcher only reads its name. */
	export interface HudLayout {
		readonly name: string;
	}

	export type ReadLayout =
		| { layout: HudLayout; ok: true }
		| { error: string; ok: false };

	export function readLayout(text: string): ReadLayout;
	export function layoutText(layout: HudLayout): string;
	export function layoutFileName(layout: HudLayout): string;
}

declare module "@hype/site/lib/tf2/hud/look" {
	/** A font of a layout (packages/tf-hud). */
	export interface FontSource {
		readonly id: string;
	}

	export function fontName(font: FontSource): string;
}
