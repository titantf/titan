import {
	ICON_BOX,
	RowIcon,
	rowClass,
} from "@hype/site/components/site/nav-row";
import { Button } from "@hype/ui/components/button";
import { cn } from "cn";
import {
	CloudOffIcon,
	LogInIcon,
	type LucideIcon,
	SettingsIcon,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { useAccount } from "../lib/queries";
import { SETTING_MARKS } from "../lib/setting-dates";
import { useNewSettings } from "../lib/use-new-settings";
import { AccountMenu } from "./account-menu";
import { CornerDot } from "./new-setting";
import { NotificationsBell } from "./notifications-bell";

const OPEN = { "--rail-open": 1 } as CSSProperties;
const CLOSED = { "--rail-open": 0 } as CSSProperties;

/**
 * A footer button in the nav list's row box (#1137): 3rem tall, the icon
 * centred in its 3rem square and the words right after it, so Sign in lines
 * up with the rows above; the icon alone in the rail (#736).
 */
function FooterButton({
	icon,
	label,
	onClick,
	rail,
}: {
	icon: LucideIcon;
	label: string;
	onClick: () => void;
	rail: boolean;
}) {
	return (
		<button
			className={cn(
				rowClass("rail"),
				rail ? "pr-0" : "@max-[14.5rem]:pr-3 @max-[14.5rem]:text-base"
			)}
			data-tip-side={rail ? "right" : undefined}
			onClick={onClick}
			style={rail ? CLOSED : OPEN}
			title={rail ? label : undefined}
			type="button"
		>
			<span className={ICON_BOX}>
				<RowIcon active={false} icon={icon} />
			</span>
			<span className={rail ? "sr-only" : "rail-label min-w-0 truncate"}>
				{label}
			</span>
		</button>
	);
}

/** A signed-out footer button with the Settings gear where the bell would be. */
function WithSettings({
	children,
	onOpenSettings,
	rail,
}: {
	children: ReactNode;
	onOpenSettings: () => void;
	rail: boolean;
}) {
	const all = useNewSettings();
	const fresh = SETTING_MARKS.some(({ id }) => all.has(id));
	return (
		<div className={cn("flex items-center gap-1", rail && "flex-col")}>
			<div className="min-w-0 flex-1">{children}</div>
			<Button
				aria-label={fresh ? "Settings, New" : "Settings"}
				className="relative size-9 shrink-0 rounded-full"
				data-tip-side={rail ? "right" : undefined}
				onClick={onOpenSettings}
				size="icon"
				title="Settings"
				variant="ghost"
			>
				<SettingsIcon />
				{fresh ? <CornerDot className="top-0.5 right-0.5" /> : null}
			</Button>
		</div>
	);
}

/**
 * Sidebar footer: who is signed in, with the bell beside them and a menu to
 * the account, their profile, settings (whatever they keep there, #849), the
 * theme and sign out; when signed
 * out, a way to the sign-in card on the Account page with the Settings gear
 * beside it (the sidebar's list has no Settings row, #1137).
 */
export function SidebarAccount({
	current,
	onGo,
	rail = false,
}: {
	/** The address: `home`, `site/forum`. */
	current: string;
	onGo: (id: string) => void;
	/** Icons only, stacked (a narrow window). */
	rail?: boolean;
}) {
	const account = useAccount();
	const me = account.data;
	const onOpenAccount = () => onGo("account");
	const onOpenSettings = () => onGo("settings");

	if (account.isPending) {
		return <div className="h-12" />;
	}
	// get_account is null only without a session (or on a 401). An error means
	// Titan is unreachable and the session is kept, so offering sign-in here
	// would replace a working session (same rule as the Account page).
	if (account.isError && me === undefined) {
		return (
			<WithSettings onOpenSettings={onOpenSettings} rail={rail}>
				<FooterButton
					icon={CloudOffIcon}
					label="Can't reach Titan"
					onClick={onOpenAccount}
					rail={rail}
				/>
			</WithSettings>
		);
	}
	if (!me) {
		return (
			<WithSettings onOpenSettings={onOpenSettings} rail={rail}>
				<FooterButton
					icon={LogInIcon}
					label="Sign in"
					onClick={onOpenAccount}
					rail={rail}
				/>
			</WithSettings>
		);
	}
	return (
		<div className={cn("flex items-center gap-1", rail && "flex-col")}>
			<AccountMenu current={current} me={me} onGo={onGo} rail={rail} />
			<NotificationsBell unread={me.unreadNotifications} />
		</div>
	);
}
