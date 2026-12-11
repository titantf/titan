"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { useSidebar } from "@hype/ui/components/sidebar";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	ChevronRightIcon,
	EllipsisIcon,
	LogOutIcon,
	MonitorIcon,
	MoonIcon,
	ShieldIcon,
	SunIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { LevelBadge } from "@/components/progression/level-badge";
import { SantaHat } from "@/components/seasonal/santa-hat";
import { useLook } from "@/hooks/use-look";
import { ACCENTS, parseAccent } from "@/lib/accent";
import { smallAvatar } from "@/lib/avatar";
import { toast } from "@/lib/toast";
import type { Me } from "@/lib/types";
import {
	AccountSections,
	AccountSubmenus,
	MENU_ROW,
	MENU_TILE,
	SHEET_GRIP_FILL,
} from "./account-links";
import { BalanceTiles } from "./balances";
import { useSetAccent } from "./look-sync";
import { profileHref } from "./user-chip";

const THEMES = [
	{ icon: SunIcon, id: "light", name: "Light" },
	{ icon: MoonIcon, id: "dark", name: "Dark" },
	{ icon: MonitorIcon, id: "system", name: "System" },
] as const;

/** A gap between the menu's groups: space, not a rule. */
const GAP = "mx-2 my-1 bg-transparent";

async function signOut() {
	// Loaded on demand: keeps better-auth out of the shell's first-load JS.
	const { authClient } = await import("@/lib/auth-client");
	const { error } = await authClient.signOut();
	if (error) {
		// Still signed in: say so instead of leaving as if signed out.
		toast.error("Could not sign out. Check your connection and try again.");
		return;
	}
	// A full page load, not a client navigation: nothing of the signed-in user
	// may stay in memory. Clearing the query cache leaves mounted observers on
	// their removed queries, so the rail kept showing the name and balances
	// until its next poll, which the live stream stretches to minutes.
	window.location.assign("/");
}

function AccountAvatar({ className, me }: { className: string; me: Me }) {
	return (
		<Avatar className={className}>
			<AvatarImage alt="" src={smallAvatar(me.user.image)} />
			<ClassAvatarFallback seed={me.user.name} />
			<SantaHat />
		</Avatar>
	);
}

/** Name, then level badge, level and Titan+. */
function Identity({ me }: { me: Me }) {
	return (
		<span className="flex min-w-0 flex-1 flex-col text-left">
			<span className="truncate font-bold text-base text-foreground leading-5">
				{me.user.name}
			</span>
			<span className="mt-1 flex items-center gap-1.5 text-muted-foreground text-xs">
				<LevelBadge kind="career" level={me.level} size={18} />
				<span className="font-mono">Level {me.level}</span>
				{me.plus ? (
					<span className="rounded-full bg-brand/15 px-1.5 py-px font-semibold text-[11px] text-brand">
						Titan+
					</span>
				) : null}
			</span>
		</span>
	);
}

export function UserMenu({
	me,
	variant = "icon",
}: {
	me: Me;
	/** `row`: the rail's account row (avatar, name, level). */
	variant?: "icon" | "row";
}) {
	const { isMobile } = useSidebar();
	const trigger = (
		<Button
			aria-label="Account"
			className={
				variant === "row"
					? "h-12 w-full justify-start gap-0 rounded-full p-0"
					: "rounded-full"
			}
			size={variant === "row" ? "default" : "icon-sm"}
			variant="ghost"
		/>
	);
	const face = (
		<>
			{/* `row` is the rail's account row: the avatar sits in the rail's 3rem
			    icon box and the name fades in beside it (`.rail-label`). */}
			<span
				className={
					variant === "row"
						? "grid size-12 shrink-0 place-items-center"
						: "contents"
				}
			>
				<AccountAvatar
					className={variant === "row" ? "size-9" : "size-7"}
					me={me}
				/>
			</span>
			{variant === "row" ? (
				<>
					<span className="rail-label min-w-0 flex-1 pl-1 text-left">
						<span className="block truncate font-bold text-sm leading-5">
							{me.user.name}
						</span>
						<span className="block truncate font-normal text-muted-foreground text-xs">
							Level {me.level}
							{me.plus ? " · Titan+" : ""}
						</span>
					</span>
					<EllipsisIcon className="rail-label mr-3.5 text-muted-foreground" />
				</>
			) : null}
		</>
	);
	return isMobile ? (
		<AccountSheet face={face} me={me} trigger={trigger} />
	) : (
		<AccountDropdown face={face} me={me} trigger={trigger} variant={variant} />
	);
}

interface MenuProps {
	face: ReactNode;
	me: Me;
	trigger: ReactElement;
}

/** Desktop: a dropdown, its pages in submenus. */
function AccountDropdown({
	face,
	me,
	trigger,
	variant,
}: MenuProps & { variant: "icon" | "row" }) {
	const router = useRouter();
	const { setTheme, theme } = useTheme();
	const { look } = useLook();
	const { setAccent } = useSetAccent();
	const profileLink = profileHref(me.user.steamId) ?? ("/profiles/me" as Route);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={trigger}>{face}</DropdownMenuTrigger>
			<DropdownMenuContent
				align={variant === "row" ? "start" : "end"}
				className="w-72 p-1.5"
				side={variant === "row" ? "top" : "bottom"}
			>
				{/* Who you are and what you hold. The row opens the profile. */}
				<div className="rounded-xl bg-muted p-1.5">
					<DropdownMenuItem
						className="gap-3 rounded-lg p-1.5"
						onClick={() => router.push(profileLink)}
					>
						<AccountAvatar className="size-11" me={me} />
						<Identity me={me} />
						<span className="flex items-center gap-0.5 text-muted-foreground text-xs">
							Profile
							<ChevronRightIcon aria-hidden="true" className="size-3.5" />
						</span>
					</DropdownMenuItem>
					<BalanceTiles balances={me.balances} className="mt-1" />
				</div>
				<DropdownMenuSeparator className={GAP} />
				<DropdownMenuGroup>
					<AccountSubmenus only={["account"]} viewer={me.user} />
					{hasRole(me.user.role, "mod") ? (
						<DropdownMenuItem
							className={MENU_ROW}
							onClick={() => router.push("/admin")}
						>
							<span className={MENU_TILE}>
								<ShieldIcon />
							</span>
							Admin console
						</DropdownMenuItem>
					) : null}
				</DropdownMenuGroup>
				<DropdownMenuSeparator className={GAP} />
				<DropdownMenuGroup>
					<AccountSubmenus only={["help", "titan", "legal"]} viewer={me.user} />
				</DropdownMenuGroup>
				<DropdownMenuSeparator className={GAP} />
				<DropdownMenuGroup>
					<DropdownMenuSub>
						<DropdownMenuSubTrigger className={MENU_ROW}>
							<span className={MENU_TILE}>
								<SunIcon />
							</span>
							Theme
						</DropdownMenuSubTrigger>
						<DropdownMenuSubContent className="w-44 p-1.5" sideOffset={6}>
							<DropdownMenuRadioGroup
								onValueChange={(value) => setTheme(String(value))}
								value={theme ?? "system"}
							>
								{THEMES.map((option) => (
									<DropdownMenuRadioItem
										className="gap-2.5 rounded-lg py-1.5 [&_svg]:text-muted-foreground"
										key={option.id}
										value={option.id}
									>
										<option.icon />
										{option.name}
									</DropdownMenuRadioItem>
								))}
							</DropdownMenuRadioGroup>
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					<DropdownMenuSub>
						<DropdownMenuSubTrigger className={MENU_ROW}>
							<span className={MENU_TILE}>
								<span
									aria-hidden="true"
									className="size-3.5 rounded-full bg-brand"
								/>
							</span>
							Accent colour
						</DropdownMenuSubTrigger>
						<DropdownMenuSubContent className="w-48 p-1.5" sideOffset={6}>
							<DropdownMenuRadioGroup
								onValueChange={(value) => setAccent(parseAccent(String(value)))}
								value={look.accent}
							>
								{ACCENTS.map((option) => (
									<DropdownMenuRadioItem
										className="gap-2.5 rounded-lg py-1.5"
										key={option.id}
										value={option.id}
									>
										<span
											aria-hidden="true"
											className={`mx-0.5 size-3.5 rounded-full ${option.swatch}`}
										/>
										{option.name}
									</DropdownMenuRadioItem>
								))}
							</DropdownMenuRadioGroup>
						</DropdownMenuSubContent>
					</DropdownMenuSub>
				</DropdownMenuGroup>
				<DropdownMenuSeparator className={GAP} />
				<DropdownMenuItem
					className={MENU_ROW}
					onClick={signOut}
					variant="destructive"
				>
					<span className={cn(MENU_TILE, "bg-destructive/10 text-destructive")}>
						<LogOutIcon />
					</span>
					Sign out
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

const SHEET_ROW =
	"flex h-12 w-full items-center gap-3 rounded-xl px-2 text-left font-medium text-sm outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/[0.08]";

/**
 * Phone: a sheet from the bottom (the dialogs' drawer, with its handle),
 * not a small dropdown with side submenus. The submenus are sections that
 * open in place.
 */
function AccountSheet({ face, me, trigger }: MenuProps) {
	const [open, setOpen] = useState(false);
	const close = () => setOpen(false);
	const { setTheme, theme } = useTheme();
	const { look } = useLook();
	const { setAccent } = useSetAccent();
	const profileLink = profileHref(me.user.steamId) ?? ("/profiles/me" as Route);
	const current = theme ?? "system";
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={trigger}>{face}</DialogTrigger>
			<DialogContent
				className={cn("gap-2.5 px-3 pt-5", SHEET_GRIP_FILL)}
				showCloseButton={false}
			>
				<DialogTitle className="sr-only">Account</DialogTitle>
				<div className="rounded-2xl bg-muted p-2">
					<Link
						className="flex items-center gap-3 rounded-xl p-1.5 outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/[0.08]"
						href={profileLink}
						onClick={close}
					>
						<AccountAvatar className="size-12" me={me} />
						<Identity me={me} />
						<span className="flex items-center gap-0.5 text-muted-foreground text-xs">
							Profile
							<ChevronRightIcon aria-hidden="true" className="size-4" />
						</span>
					</Link>
					<BalanceTiles balances={me.balances} className="mt-1.5" />
				</div>
				{hasRole(me.user.role, "mod") ? (
					<div className="rounded-2xl bg-muted/70 p-1">
						<Link className={SHEET_ROW} href="/admin" onClick={close}>
							<span className={MENU_TILE}>
								<ShieldIcon />
							</span>
							Admin console
						</Link>
					</div>
				) : null}
				<AccountSections onNavigate={close} viewer={me.user} />
				<div className="flex flex-col gap-2.5 rounded-2xl bg-muted/70 p-2.5">
					<div className="flex items-center justify-between gap-2">
						<span className="font-medium text-sm">Theme</span>
						<div className="flex rounded-full bg-background/70 p-0.5 dark:bg-background/45">
							{THEMES.map((option) => (
								<button
									aria-label={option.name}
									aria-pressed={current === option.id}
									className={cn(
										"grid h-8 w-10 place-items-center rounded-full text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4",
										current === option.id && "bg-foreground text-background"
									)}
									key={option.id}
									onClick={() => setTheme(option.id)}
									type="button"
								>
									<option.icon aria-hidden="true" />
								</button>
							))}
						</div>
					</div>
					<div className="flex flex-col gap-2">
						<span className="font-medium text-sm">Accent colour</span>
						<div className="grid grid-cols-6 justify-items-center gap-y-2">
							{ACCENTS.map((option) => (
								<button
									aria-label={option.name}
									aria-pressed={look.accent === option.id}
									className={cn(
										"grid size-9 place-items-center rounded-full text-white outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-muted",
										option.swatch
									)}
									key={option.id}
									onClick={() => setAccent(parseAccent(option.id))}
									type="button"
								>
									{look.accent === option.id ? (
										<CheckIcon
											aria-hidden="true"
											className="size-4"
											strokeWidth={3}
										/>
									) : null}
								</button>
							))}
						</div>
					</div>
				</div>
				<button
					className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-destructive/10 font-semibold text-destructive text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-destructive/15"
					onClick={signOut}
					type="button"
				>
					<LogOutIcon aria-hidden="true" className="size-4" />
					Sign out
				</button>
			</DialogContent>
		</Dialog>
	);
}
