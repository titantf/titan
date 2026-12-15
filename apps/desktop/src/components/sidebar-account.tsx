import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import {
	CloudOffIcon,
	ExternalLinkIcon,
	LogInIcon,
	LogOutIcon,
	SettingsIcon,
	UserIcon,
} from "lucide-react";

import { formatNumber } from "../lib/format";
import { keys, useAccount, useCommand } from "../lib/queries";
import { BalanceTiles } from "./balance-tiles";
import { AuthorAvatar } from "./chat-author";
import { LevelChip } from "./level-chip";
import { NotificationsBell } from "./notifications-bell";

// The website's account row and menu (apps/web/src/components/site/
// user-menu.tsx): rows with an icon tile, under a head card with the player,
// their level and their balances.
const MENU_ROW = "gap-2.5 rounded-lg px-1.5 py-1.5";
const MENU_TILE =
	"grid size-7 shrink-0 place-items-center rounded-md bg-foreground/[0.06] text-foreground/80 [&_svg]:size-4";
const PLUS_PILL =
	"shrink-0 rounded-full bg-brand/15 px-1.5 py-px font-semibold text-[11px] text-brand-text leading-4";

/**
 * Sidebar footer: who is signed in, with the bell beside them and a menu to
 * the account, their profile, settings and sign out; when signed out, a way
 * to the sign-in card on the Account page.
 */
export function SidebarAccount({
	onOpenAccount,
	onOpenSettings,
}: {
	onOpenAccount: () => void;
	onOpenSettings: () => void;
}) {
	const account = useAccount();
	const openSite = useCommand("open_site");
	const signOut = useCommand("sign_out", [keys.account]);
	const me = account.data;

	if (account.isPending) {
		return <div className="h-12" />;
	}
	// get_account is null only without a session (or on a 401). An error means
	// Titan is unreachable and the session is kept, so offering sign-in here
	// would replace a working session (same rule as the Account page).
	if (account.isError && me === undefined) {
		return (
			<Button
				className="h-12 w-full justify-start rounded-full"
				onClick={onOpenAccount}
				variant="ghost"
			>
				<CloudOffIcon data-icon="inline-start" />
				Can't reach Titan
			</Button>
		);
	}
	if (!me) {
		return (
			<Button
				className="h-12 w-full justify-start rounded-full"
				onClick={onOpenAccount}
				variant="ghost"
			>
				<LogInIcon data-icon="inline-start" />
				Sign in
			</Button>
		);
	}
	const { steamId } = me.user;
	const author = { avatar: me.user.image ?? "", name: me.user.name };
	return (
		<div className="flex items-center gap-1">
			<DropdownMenu modal={false}>
				<DropdownMenuTrigger className="flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-full py-1 pr-3 pl-1.5 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-foreground/[0.06]">
					{/* The name is the visible label (axe label-content-name-mismatch);
					    the picture would only repeat it. */}
					<span aria-hidden="true" className="shrink-0">
						<AuthorAvatar author={author} className="size-9" />
					</span>
					<span className="min-w-0 flex-1">
						<span className="block truncate font-bold text-sm leading-5">
							<span className="sr-only">Account menu for </span>
							{me.user.name}
						</span>
						<span className="block truncate text-muted-foreground text-xs leading-4">
							Level {formatNumber(me.level)}
							{me.plus ? " · Titan+" : ""}
						</span>
					</span>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-80 p-1.5" side="top">
					{/* A menu may only hold menu rows, so this is for the eye: the row
					    above says the name and level, the Account page the balances. */}
					<div aria-hidden="true" className="rounded-xl bg-muted p-1.5">
						<div className="flex items-center gap-2.5 px-1 pt-1 pb-2">
							<AuthorAvatar author={author} className="size-11" />
							<div className="min-w-0 flex-1">
								<div className="flex items-center gap-1.5">
									<span className="truncate font-bold text-sm leading-5">
										{me.user.name}
									</span>
									{me.plus ? <span className={PLUS_PILL}>Titan+</span> : null}
								</div>
								<LevelChip className="mt-1" level={me.level} long />
							</div>
						</div>
						<BalanceTiles balances={me.balances} />
					</div>
					<DropdownMenuSeparator className="mx-2 my-1 bg-transparent" />
					<DropdownMenuItem className={MENU_ROW} onClick={onOpenAccount}>
						<span className={MENU_TILE}>
							<UserIcon />
						</span>
						Account
					</DropdownMenuItem>
					{steamId ? (
						<DropdownMenuItem
							className={MENU_ROW}
							onClick={() => openSite.mutate({ path: `/u/${steamId}` })}
						>
							<span className={MENU_TILE}>
								<ExternalLinkIcon />
							</span>
							Profile on titan.tf
						</DropdownMenuItem>
					) : null}
					<DropdownMenuItem className={MENU_ROW} onClick={onOpenSettings}>
						<span className={MENU_TILE}>
							<SettingsIcon />
						</span>
						Settings
					</DropdownMenuItem>
					<DropdownMenuSeparator className="mx-2 my-1 bg-transparent" />
					<DropdownMenuItem
						className={MENU_ROW}
						disabled={signOut.isPending}
						onClick={() => signOut.mutate(undefined)}
						variant="destructive"
					>
						<span className="grid size-7 shrink-0 place-items-center rounded-md bg-destructive/10 [&_svg]:size-4">
							<LogOutIcon />
						</span>
						Sign out
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<NotificationsBell unread={me.unreadNotifications} />
		</div>
	);
}
