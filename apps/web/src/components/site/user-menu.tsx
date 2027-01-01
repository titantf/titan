"use client";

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
	CircleUserRoundIcon,
	LogOutIcon,
} from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactElement, type ReactNode, useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { LevelNum } from "@/components/core/num";
import type { FlairContext } from "@/components/flair/flair-model";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerLevels } from "@/components/progression/player-levels";
import { RAIL_MENU, useRailAnchor } from "@/components/site/nav-row";
import { profileHref } from "@/components/site/user-chip";
import { useCloseOnNewPage } from "@/hooks/use-close-on-new-page";
import { useLook } from "@/hooks/use-look";
import { useShownBalances } from "@/hooks/use-shown-balances";
import { useI18n, useT } from "@/i18n/provider";
import { ACCENTS, parseAccent } from "@/lib/accent";
import { leaveSignedOut } from "@/lib/leave-signed-out";
import { endSession } from "@/lib/sign-out";
import { toast } from "@/lib/toast";
import type { Me } from "@/lib/types";
import { CustomiseRow } from "./account-links";
import { BalanceTiles } from "./balances";
import { DisplaySwitchItems, DisplaySwitchRows } from "./display-switches";
import { MenuFinePrint } from "./menu-fine-print";
import {
	MENU_ROW,
	MENU_TILE,
	MenuPlaceItems,
	MenuPlaceSections,
	SHEET_ROW,
} from "./menu-places";
import { MyMarks } from "./my-marks";
import {
	SiteThemeRow,
	ThemePill,
	ThemeSnowRow,
	ThemeSubmenu,
} from "./theme-options";
import { useSetAccent } from "./use-set-look";

const AvatarPicker = dynamic(
	() => import("@/components/flair/avatar-picker").then((m) => m.AvatarPicker),
	{ ssr: false }
);

/** A gap between the menu's groups: space, not a rule. */
const GAP = "mx-2 my-1 bg-transparent";

/** `failed` is what to say when the player is still signed in. */
async function signOut(failed: string) {
	if (!(await endSession())) {
		// Still signed in: say so instead of leaving as if signed out.
		toast.error(failed);
		return;
	}
	await leaveSignedOut();
}

function AccountAvatar({
	className,
	context,
	me,
}: {
	className: string;
	/** "profile" in the open menu: what they wear plays there. */
	context?: FlairContext;
	me: Me;
}) {
	return (
		<PlayerPicture
			className={className}
			context={context}
			player={{
				avatar: me.user.image,
				flair: me.flair,
				name: me.user.name,
				steamId: me.user.steamId,
			}}
		/>
	);
}

/**
 * Name, role symbol and "Profile" on one baseline. The name gives way (truncates)
 * first; the badge and the link never wrap or shrink. The levels sit in a row
 * of their own (`Levels`).
 */
function Identity({ chevron, me }: { chevron: string; me: Me }) {
	const t = useT();
	return (
		<span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left">
			<span className="min-w-0 truncate font-bold text-base text-foreground leading-5">
				{me.user.name}
			</span>
			<MyMarks className="self-center" me={me} />
			<span className="ml-auto flex shrink-0 items-center gap-0.5 self-center whitespace-nowrap pl-1 text-muted-foreground text-xs">
				{t("Profile")}
				<ChevronRightIcon aria-hidden="true" className={chevron} />
			</span>
		</span>
	);
}

/** Every level of the account (career, season, collectors), as chips. */
function Levels({ className, me }: { className: string; me: Me }) {
	return (
		<PlayerLevels
			career={me.level}
			className={className}
			onMuted
			rebirths={me.rebirths}
			steamId={me.user.steamId}
		/>
	);
}

/** The player's own balances, without a win the board still has to show. */
const OwnBalanceTiles = ({ balances }: Pick<Me, "balances">) => (
	<BalanceTiles balances={useShownBalances(balances)} className="mt-2" />
);

export function UserMenu({
	me,
	variant = "icon",
}: {
	me: Me;
	/** `row`: the rail's account row (avatar, name, level). */
	variant?: "icon" | "row";
}) {
	const t = useT();
	const { isMobile } = useSidebar();
	const [avatar, setAvatar] = useState(false);
	const picker = useOpenedOnce(avatar);
	const rail = useRailAnchor<HTMLButtonElement>();
	const row = variant === "row" && !isMobile;
	const trigger = (
		<Button
			className={
				variant === "row"
					? "h-12 w-full justify-start gap-0 rounded-full p-0"
					: "rounded-full"
			}
			data-rail-menu={row ? "" : undefined}
			ref={row ? rail.ref : undefined}
			size={variant === "row" ? "default" : "icon-sm"}
			variant="ghost"
		/>
	);
	const face = (
		<>
			{/* Before the visible name and level, which stay part of the button's name. */}
			<span className="sr-only">{t("Account")}</span>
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
				<span className="rail-label min-w-0 flex-1 pr-3 pl-1 text-left">
					<span className="flex min-w-0 items-center gap-1.5">
						<span className="min-w-0 truncate font-bold text-sm leading-5">
							{me.user.name}
						</span>
						<MyMarks me={me} />
					</span>
					<span className="block truncate font-normal text-muted-foreground text-xs">
						{t("Level")} <LevelNum value={me.level} />
					</span>
				</span>
			) : null}
		</>
	);
	const menu = { face, me, onAvatar: () => setAvatar(true), trigger };
	return (
		<>
			{isMobile ? (
				<AccountSheet {...menu} />
			) : (
				<AccountDropdown {...menu} anchor={row ? rail.anchor : undefined} />
			)}
			{/* Over the page you are on, outside the menu that closes (#1525). */}
			{picker && me.user.steamId ? (
				<AvatarPicker
					name={me.user.name}
					onOpenChange={setAvatar}
					open={avatar}
					steamId={me.user.steamId}
				/>
			) : null}
		</>
	);
}

interface MenuProps {
	face: ReactNode;
	me: Me;
	/** "Change avatar" was pressed. */
	onAvatar: () => void;
	trigger: ReactElement;
}

/** Desktop: a dropdown, its submenus beside it. */
function AccountDropdown({
	anchor,
	face,
	me,
	onAvatar,
	trigger,
}: MenuProps & {
	/** The rail's account row: open beside the closed rail (`useRailAnchor`). */
	anchor?: ReturnType<typeof useRailAnchor>["anchor"];
}) {
	const [open, setOpen] = useState(false);
	useCloseOnNewPage(() => setOpen(false));
	const t = useT();
	const router = useRouter();
	const { lang } = useI18n();
	const { look } = useLook();
	const { setAccent } = useSetAccent();
	const profileLink = ((profileHref(me.user.steamId) as string | null) ??
		"/profiles/me") as Route;
	return (
		<DropdownMenu onOpenChange={setOpen} open={open}>
			<DropdownMenuTrigger render={trigger}>{face}</DropdownMenuTrigger>
			<DropdownMenuContent
				{...(anchor ? { ...RAIL_MENU, anchor } : { align: "end" as const })}
				className="w-72 p-1.5"
				lang={lang}
			>
				{/* Who you are and what you hold. The row opens the profile. */}
				<div className="rounded-xl bg-muted p-1.5">
					<DropdownMenuItem
						className="gap-3 rounded-lg p-1.5"
						onClick={() => router.push(profileLink)}
					>
						<AccountAvatar className="size-11" context="profile" me={me} />
						<Identity chevron="size-3.5" me={me} />
					</DropdownMenuItem>
					<Levels className="mt-1 px-1.5" me={me} />
					<OwnBalanceTiles balances={me.balances} />
				</div>
				<DropdownMenuSeparator className={GAP} />
				<DropdownMenuGroup>
					<DropdownMenuItem className={MENU_ROW} onClick={onAvatar}>
						<span className={MENU_TILE}>
							<CircleUserRoundIcon />
						</span>
						{t("Change avatar")}
					</DropdownMenuItem>
					{/* The player's own order (#849); Studio, help and legal too. */}
					<MenuPlaceItems />
				</DropdownMenuGroup>
				<DropdownMenuSeparator className={GAP} />
				<DropdownMenuGroup>
					<CustomiseRow />
					<ThemeSubmenu rowClassName={MENU_ROW} tileClassName={MENU_TILE} />
					<DropdownMenuSub>
						<DropdownMenuSubTrigger className={MENU_ROW}>
							<span className={MENU_TILE}>
								<span
									aria-hidden="true"
									className="size-3.5 rounded-full bg-brand"
								/>
							</span>
							{t("Accent colour")}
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
										{t(option.name)}
									</DropdownMenuRadioItem>
								))}
							</DropdownMenuRadioGroup>
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					<DisplaySwitchItems
						rowClassName={MENU_ROW}
						tileClassName={MENU_TILE}
					/>
				</DropdownMenuGroup>
				<DropdownMenuSeparator className={GAP} />
				<DropdownMenuItem
					className={MENU_ROW}
					onClick={() =>
						signOut(
							t("Could not sign out. Check your connection and try again.")
						)
					}
					variant="destructive"
				>
					<span className={cn(MENU_TILE, "bg-destructive/10 text-destructive")}>
						<LogOutIcon />
					</span>
					{t("Sign out")}
				</DropdownMenuItem>
				{/* The build, then the owner line (#1054). */}
				<DropdownMenuSeparator className={GAP} />
				<MenuFinePrint className="px-1.5 pt-0.5 pb-1.5" />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/**
 * Phone: a sheet from the bottom (the dialogs' drawer, with its handle),
 * not a small dropdown with side submenus. The submenus are sections that
 * open in place.
 */
function AccountSheet({ face, me, onAvatar, trigger }: MenuProps) {
	const t = useT();
	const [open, setOpen] = useState(false);
	const close = () => setOpen(false);
	const { lang } = useI18n();
	const { look } = useLook();
	const { setAccent } = useSetAccent();
	const profileLink = ((profileHref(me.user.steamId) as string | null) ??
		"/profiles/me") as Route;
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={trigger}>{face}</DialogTrigger>
			<DialogContent
				className="gap-2.5 px-3 pt-5"
				lang={lang}
				showCloseButton={false}
			>
				<DialogTitle className="sr-only">{t("Account")}</DialogTitle>
				<div className="rounded-2xl bg-muted p-2">
					<Link
						className="flex items-center gap-3 rounded-xl p-1.5 outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/[0.08]"
						href={profileLink}
						onClick={close}
					>
						<AccountAvatar className="size-12" context="profile" me={me} />
						<Identity chevron="size-4" me={me} />
					</Link>
					<Levels className="mt-1.5 px-1.5" me={me} />
					<OwnBalanceTiles balances={me.balances} />
				</div>
				<div className="flex flex-col gap-0.5 rounded-2xl bg-muted/70 p-1">
					<button
						className={SHEET_ROW}
						onClick={() => {
							close();
							onAvatar();
						}}
						type="button"
					>
						<span className={MENU_TILE}>
							<CircleUserRoundIcon />
						</span>
						{t("Change avatar")}
					</button>
					<MenuPlaceSections onNavigate={close} />
				</div>
				<div className="flex flex-col gap-2.5 rounded-2xl bg-muted/70 p-2.5">
					<div className="flex items-center justify-between gap-2">
						<span className="font-medium text-sm">{t("Theme")}</span>
						<ThemePill />
					</div>
					<SiteThemeRow />
					<ThemeSnowRow />
					<DisplaySwitchRows />
					<div className="flex flex-col gap-2">
						<span className="font-medium text-sm">{t("Accent colour")}</span>
						<div className="grid grid-cols-6 justify-items-center gap-y-2">
							{ACCENTS.map((option) => (
								<button
									aria-label={t(option.name)}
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
					onClick={() =>
						signOut(
							t("Could not sign out. Check your connection and try again.")
						)
					}
					type="button"
				>
					<LogOutIcon aria-hidden="true" className="size-4" />
					{t("Sign out")}
				</button>
				<MenuFinePrint className="px-1 pt-1" />
			</DialogContent>
		</Dialog>
	);
}
