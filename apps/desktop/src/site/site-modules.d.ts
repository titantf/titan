// The parts of packages/site the launcher imports (`@hype/site/`, see
// vite.config.ts), as the launcher's type check sees them: it checks the
// launcher's files, and the website's are checked with the website (`@/`
// means its own folders there). answer.test.ts holds these to the real ones.

declare module "@hype/site/components/flair/flair-owner" {
	export function othersOffRule(
		viewerSteamId: string | null | undefined
	): string;
}

declare module "@hype/site/components/player/player-picture" {
	import type { FlairLoadout } from "@hype/contracts/flair-catalog";
	import type { ComponentType, ReactNode } from "react";

	export interface PicturePlayer {
		avatar?: string | null;
		flair?: FlairLoadout | null;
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
	import type { ComponentType } from "react";

	export const ActivityFeed: ComponentType<{
		author?: string;
		initialScope?: string;
		showComposer?: boolean;
		showScope?: boolean;
	}>;
}

declare module "@hype/site/components/social/role-mark" {
	import type { RoleMarkKind } from "@hype/contracts/role-marks";
	import type { ComponentType } from "react";

	export const RoleMark: ComponentType<{
		className?: string;
		kind: RoleMarkKind;
		label?: string;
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
	export function countWords(count: number, claim?: boolean): string;
	export const RowCount: ComponentType<{
		claim?: boolean;
		className?: string;
		count: number;
	}>;
	export const RowIcon: ComponentType<{
		active: boolean;
		badge?: number;
		bell?: boolean;
		claim?: boolean;
		icon: LucideIcon;
		mark?: ReactNode;
		small?: boolean;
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

declare module "@hype/site/lib/platform" {
	export type SiteFetch = (
		path: string,
		init?: RequestInit
	) => Promise<Response>;

	export interface Platform {
		failedPicture: "hide" | "retry";
		fetch: SiteFetch;
		openVideo: ((url: string) => void) | null;
		origin: () => string;
		pushUrl: (href: string) => void;
		signIn: (url: string) => void;
	}

	export function platform(): Platform;
	export function setPlatform(next: Platform): void;
	export const siteFetch: SiteFetch;
}
