import { Button } from "@hype/ui/components/button";
import { cn } from "cn";
import {
	DownloadIcon,
	FolderOpenIcon,
	MessagesSquareIcon,
	MoonIcon,
	PlayIcon,
	ServerIcon,
	SettingsIcon,
	SunIcon,
	UserIcon,
} from "lucide-react";

import { useCommand, useGame } from "../lib/queries";
import { isTauri } from "../lib/tauri";
import { useTheme } from "../lib/theme";
import type { CaptionMode } from "../lib/types";
import { useResizableSidebar } from "../lib/use-resizable-sidebar";
import { TitanMark } from "./logo";
import { Dot } from "./page";
import { SidebarAccount } from "./sidebar-account";
import { SidebarNav } from "./sidebar-nav";
import { SidebarResizeHandle } from "./sidebar-resize-handle";

export const PAGES = [
	{ icon: DownloadIcon, id: "downloads", label: "Downloads" },
	{ icon: FolderOpenIcon, id: "custom", label: "Custom folder" },
	{ icon: ServerIcon, id: "servers", label: "Servers" },
	{ icon: MessagesSquareIcon, id: "chat", label: "Chat" },
	{ icon: UserIcon, id: "account", label: "Account" },
	{ icon: SettingsIcon, id: "settings", label: "Settings" },
] as const;
export type PageId = (typeof PAGES)[number]["id"];

export const isPage = (id: string): id is PageId =>
	PAGES.some((p) => p.id === id);

const SIDEBAR_ID = "app-sidebar";

function GameStatus() {
	const game = useGame();
	const install = game.data?.install;
	let tone: "ok" | "err" | "off" = "off";
	if (install) {
		tone = "ok";
	} else if (game.data) {
		tone = "err";
	}
	let label = "Detecting TF2…";
	if (install) {
		label = install.patchVersion
			? `TF2 · patch ${install.patchVersion}`
			: "TF2 found";
	} else if (game.data) {
		label = "TF2 not found";
	}
	return (
		<div className="flex min-w-0 items-center gap-2 text-muted-foreground text-xs">
			<Dot tone={tone} />
			<span className="truncate">{label}</span>
		</div>
	);
}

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
 * The left rail: brand, navigation, Launch TF2, game status and the account.
 * Resizable by its right edge; under 14.5rem (232 px, its narrow end) the
 * launch block tightens so every label still fits on one line.
 */
export function Sidebar({
	caption,
	onNavigate,
	page,
}: {
	caption: CaptionMode;
	onNavigate: (id: string) => void;
	page: PageId;
}) {
	const { resolvedTheme, setTheme } = useTheme();
	const launch = useCommand("launch_tf2");
	const sidebar = useResizableSidebar();
	return (
		<aside
			aria-label="Sidebar"
			className="@container relative flex shrink-0 flex-col"
			id={SIDEBAR_ID}
			style={{ width: sidebar.width }}
		>
			<div
				className={cn(
					"flex items-center gap-2.5 px-5 pb-5 [&_*]:pointer-events-none",
					SIDEBAR_TOP[caption]
				)}
				data-tauri-drag-region
			>
				<TitanMark className="h-9" small />
				<div className="leading-none">
					<div className="font-display font-extrabold text-[15px] uppercase tracking-tight">
						titan
					</div>
					<div className="mt-1 font-semibold text-[10px] text-muted-foreground uppercase tracking-[0.14em]">
						Launcher
					</div>
				</div>
			</div>
			<SidebarNav current={page} items={PAGES} onGo={onNavigate} />
			<div className="space-y-3 p-4 @max-[14.5rem]:px-3">
				<button
					className="ln-play flex w-full items-center @max-[14.5rem]:gap-2.5 gap-3 rounded-2xl @max-[14.5rem]:px-3 px-4 py-3.5 text-left"
					disabled={launch.isPending}
					onClick={() => launch.mutate(undefined)}
					type="button"
				>
					<span className="flex @max-[14.5rem]:size-8 size-9 shrink-0 items-center justify-center rounded-full bg-brand-foreground text-brand">
						<PlayIcon className="size-4 translate-x-px fill-current" />
					</span>
					<span className="min-w-0">
						<span className="block whitespace-nowrap font-display font-extrabold @max-[14.5rem]:text-base text-lg uppercase leading-none tracking-tight">
							Launch TF2
						</span>
						<span className="mt-1 block truncate text-[12px] opacity-80">
							Team Fortress 2
						</span>
					</span>
				</button>
				<div className="flex items-center justify-between gap-2 px-1">
					<GameStatus />
					<Button
						aria-label="Toggle theme"
						className="shrink-0 rounded-full"
						onClick={() =>
							setTheme(resolvedTheme === "dark" ? "light" : "dark")
						}
						size="icon-sm"
						variant="ghost"
					>
						{resolvedTheme === "dark" ? <SunIcon /> : <MoonIcon />}
					</Button>
				</div>
				<SidebarAccount
					onOpenAccount={() => onNavigate("account")}
					onOpenSettings={() => onNavigate("settings")}
				/>
				{import.meta.env.DEV && !isTauri() ? (
					<p className="truncate px-1 text-[11px] text-muted-foreground">
						Browser preview · mocked backend
					</p>
				) : null}
			</div>
			<SidebarResizeHandle controls={SIDEBAR_ID} sidebar={sidebar} />
		</aside>
	);
}
