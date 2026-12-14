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
		<div className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs">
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
	onNavigate: (id: PageId) => void;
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
					<div className="font-display text-[15px] font-extrabold tracking-tight uppercase">
						titan
					</div>
					<div className="text-muted-foreground mt-1 text-[10px] font-semibold tracking-[0.14em] uppercase">
						Launcher
					</div>
				</div>
			</div>
			<nav className="flex flex-1 flex-col gap-1 px-3">
				{PAGES.map((item) => (
					<button
						aria-current={page === item.id ? "page" : undefined}
						className={cn(
							"ln-nav-row flex h-10 min-w-0 items-center gap-3 rounded-full px-4 text-left text-[15px] transition-colors",
							page === item.id
								? "bg-foreground/[0.06] text-foreground font-semibold"
								: "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
						)}
						key={item.id}
						onClick={() => onNavigate(item.id)}
						type="button"
					>
						<item.icon className="size-[18px] shrink-0" />
						<span className="truncate">{item.label}</span>
					</button>
				))}
			</nav>
			<div className="space-y-3 p-4 @max-[14.5rem]:px-3">
				<button
					className="ln-play flex w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-left @max-[14.5rem]:gap-2.5 @max-[14.5rem]:px-3"
					disabled={launch.isPending}
					onClick={() => launch.mutate(undefined)}
					type="button"
				>
					<span className="bg-brand-foreground text-brand flex size-9 shrink-0 items-center justify-center rounded-full @max-[14.5rem]:size-8">
						<PlayIcon className="size-4 translate-x-px fill-current" />
					</span>
					<span className="min-w-0">
						<span className="font-display block text-lg leading-none font-extrabold tracking-tight whitespace-nowrap uppercase @max-[14.5rem]:text-base">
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
					<p className="text-muted-foreground truncate px-1 text-[11px]">
						Browser preview · mocked backend
					</p>
				) : null}
			</div>
			<SidebarResizeHandle controls={SIDEBAR_ID} sidebar={sidebar} />
		</aside>
	);
}
