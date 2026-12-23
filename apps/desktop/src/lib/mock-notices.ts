// Browser mock of the Windows notifications (src-tauri/src/notices/), part of
// mock-settings.ts. Scenarios:
// - `notices-off`: this PC or titan.tf can't do them, so Settings has none;
// - `notices-blocked`: Windows was told not to show the launcher's;
// - `notice-clicked`: the window opens after a click on one.
import { type NoticeSettings, withNoticePatch } from "./notice-settings";
import type { Commands } from "./types";

type NoticesCommands = {
	[K in "get_notice_settings" | "save_notice_settings" | "take_notice_page"]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"];
};

export function createNoticesMock(scenarios: ReadonlySet<string>) {
	let settings: NoticeSettings = {
		available: !scenarios.has("notices-off"),
		blocked: scenarios.has("notices-blocked"),
		categories: {
			activity: false,
			casino: true,
			forum: true,
			items: true,
			market: true,
			store: true,
			support: true,
			system: true,
			team: true,
			trading: true,
		},
		launcher: true,
		quietInGame: true,
		showPrivateText: false,
	};
	let page = scenarios.has("notice-clicked") ? "/tickets/12" : null;
	const commands: NoticesCommands = {
		get_notice_settings: () => settings,
		save_notice_settings: ({ patch }) => {
			settings = withNoticePatch(settings, patch);
			return settings;
		},
		take_notice_page: () => {
			const taken = page;
			page = null;
			return taken;
		},
	};
	return { commands };
}
