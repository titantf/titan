import { cn } from "cn";

import { useCustomising } from "../lib/nav-layout-store";
import { isServersPlace, SERVERS_PLACE } from "../lib/sidebar-items";
import { SIDEBAR_RAIL } from "../lib/sidebar-width";
import { isTauri } from "../lib/tauri";
import type { CaptionMode } from "../lib/types";
import { useResizableSidebar } from "../lib/use-resizable-sidebar";
import { TitanMark } from "./logo";
import { PlayButton } from "./play-button";
import { SidebarAccount } from "./sidebar-account";
import { SidebarNav } from "./sidebar-nav";
import { SidebarResizeHandle } from "./sidebar-resize-handle";

/** The launcher's own pages; the sidebar's list is lib/sidebar-items.ts. */
export const PAGES = [
	"home",
	"feed",
	"downloads",
	"huds",
	"custom",
	"chat",
	"account",
	"settings",
] as const;
/** `site`: a titan.tf page (`site/forum`, `site/u/<steamId>`). */
export type PageId = (typeof PAGES)[number] | "site";

export const isPage = (id: string): id is PageId =>
	id === "site" || PAGES.some((p) => p === id);

const SIDEBAR_ID = "app-sidebar";

/**
 * Sidebar top padding per caption mode: the Windows 11 caption already gives
 * the air, macOS leaves 44 px for the traffic lights.
 */
const SIDEBAR_TOP: Record<CaptionMode, string> = {
	custom: "pt-6",
	native: "pt-6",
	overlay: "pt-11",
	tinted: "pt-2",
};

/**
 * The left rail: brand, navigation, PLAY with its menu (#1505) and the
 * account.
 * Resizable by its right edge; under 14.5rem (232 px, its narrow end) the
 * play block tightens so every label still fits on one line. In a window
 * under 768 px it is a rail of icons with their names as tooltips (#736),
 * full width again while the player arranges it.
 */
export function Sidebar({
	caption,
	item,
	onNavigate,
	page,
}: {
	caption: CaptionMode;
	/** The page's own part of the address: `forum` in `site/forum`. */
	item: string | null;
	onNavigate: (id: string) => void;
	page: PageId;
}) {
	const sidebar = useResizableSidebar();
	const customising = useCustomising();
	const rail = sidebar.rail && !customising;
	const current = item ? `${page}/${item}` : page;
	return (
		<aside
			aria-label="Sidebar"
			className="@container relative flex shrink-0 flex-col"
			data-rail={rail || undefined}
			id={SIDEBAR_ID}
			style={{ width: rail ? SIDEBAR_RAIL : sidebar.width }}
		>
			<div
				className={cn(
					"flex items-center gap-2.5 pb-5 [&_*]:pointer-events-none",
					// The rows' 1rem from the edge, the mark centred over their
					// 3rem icon column, as titan.tf's logo over its rail.
					rail ? "justify-center px-3" : "px-4",
					SIDEBAR_TOP[caption]
				)}
				data-tauri-drag-region
			>
				<span className="grid w-12 shrink-0 place-items-center">
					<TitanMark className="h-9" small />
				</span>
				{rail ? null : (
					<div className="leading-none">
						<div className="font-display font-extrabold text-[15px] uppercase tracking-tight">
							Titan
						</div>
						<div className="mt-1 font-semibold text-[10px] text-muted-foreground uppercase tracking-[0.14em]">
							Launcher
						</div>
					</div>
				)}
			</div>
			<SidebarNav current={current} onGo={onNavigate} rail={rail} />
			<div
				className={cn("space-y-3 p-4", rail ? "px-3" : "@max-[14.5rem]:px-3")}
			>
				<PlayButton
					onServers={() => onNavigate(SERVERS_PLACE)}
					rail={rail}
					serversOpen={isServersPlace(current)}
				/>
				<SidebarAccount current={current} onGo={onNavigate} rail={rail} />
				{import.meta.env.DEV && !isTauri() && !rail ? (
					<p className="truncate px-1 text-[11px] text-muted-foreground">
						Browser preview · mocked backend
					</p>
				) : null}
			</div>
			{rail ? null : (
				<SidebarResizeHandle controls={SIDEBAR_ID} sidebar={sidebar} />
			)}
		</aside>
	);
}
