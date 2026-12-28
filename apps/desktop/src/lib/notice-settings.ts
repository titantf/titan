// Notifications in types and rules (#1532): the bell's list, and the switches
// under Settings > Notifications (src-tauri/src/notices/settings.rs). The
// switches live on the titan.tf account; the hooks are in notices.ts.
import type { SettingKey } from "./settings-index";

export interface NotificationItem {
	category: string;
	createdAt: string;
	/** Site path it points to (`/market/123`), null when none. */
	href: string | null;
	id: string;
	message: string;
	read: boolean;
	title: string;
}

export interface NoticeSettings {
	/** This PC and titan.tf can both do it. */
	available: boolean;
	/** Windows was told not to show the launcher's notifications. */
	blocked: boolean;
	/** One switch per category, the same for every place. */
	categories: Record<string, boolean>;
	launcher: boolean;
	quietInGame: boolean;
	/** Repeat what somebody wrote, not only who. */
	showPrivateText: boolean;
}

/** Only what changes. */
export type NoticePatch = Partial<
	Omit<NoticeSettings, "available" | "blocked">
>;

/** Part of `Commands` in types.ts. */
export interface NoticeCommands {
	get_notice_settings: { args: undefined; result: NoticeSettings };
	/** The 20 newest, or the 20 newest unread ones. */
	get_notifications: {
		args: { unread: boolean };
		result: NotificationItem[];
	};
	mark_notifications_read: {
		args: { all?: boolean; ids?: string[] };
		result: number;
	};
	save_notice_settings: {
		args: { patch: NoticePatch };
		result: NoticeSettings;
	};
	/** The titan.tf page of the Windows notification clicked last, once. */
	take_notice_page: { args: undefined; result: string | null };
}

/** Part of `Events` in types.ts. */
export interface NoticeEvents {
	/** A Windows notification was clicked: `take_notice_page` has its page. */
	"notices://open": null;
}

/** The settings with a change that is still being saved on top. */
export const withNoticePatch = (
	settings: NoticeSettings,
	patch: NoticePatch | undefined
): NoticeSettings => ({
	...settings,
	...patch,
	categories: { ...settings.categories, ...patch?.categories },
});

/** The portable launcher's own switch for them; an installed one has none. */
export const noticesHere = (
	portable: boolean,
	windowsNotifications: boolean | undefined
): boolean | null => (portable ? Boolean(windowsNotifications) : null);

/** Whether this launcher shows them; `here` comes from `noticesHere`. */
export const noticesOn = (
	settings: NoticeSettings | undefined,
	here: boolean | null
): boolean =>
	Boolean(settings?.available && settings.launcher) && here !== false;

/** Rows of Settings > Notifications; the last three only while they are on. */
const NOTICE_ROWS = new Set<SettingKey>([
	"notices",
	"notices-quiet",
	"notices-text",
	"notices-kinds",
]);

/** Whether the Settings page has this row now; true for every other section. */
export function noticeRowShown(
	key: SettingKey,
	settings: NoticeSettings | undefined,
	here: boolean | null
): boolean {
	if (!NOTICE_ROWS.has(key)) {
		return true;
	}
	return key === "notices"
		? Boolean(settings?.available)
		: noticesOn(settings, here);
}
