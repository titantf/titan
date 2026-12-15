// Browser mock of the commands that only open or report something (a folder,
// the logs, quit, error reports, the right-click menu's Open in browser and
// Inspect) and the account's sidebar layout (src-tauri/src/nav_layout.rs),
// split out of mock.ts. Scenarios:
// - `nav-layout-404`: the account route isn't deployed (layout stays local);
// - `nav-layout-saved`: the account already has a layout (Servers first,
//   Chat hidden), taken over on sign-in when this PC has none newer.
import type { Commands } from "./types";

type ShellCommand =
	| "get_nav_layout"
	| "open_devtools"
	| "open_custom_folder"
	| "open_link"
	| "open_logs_dir"
	| "quit_app"
	| "report_client_error"
	| "reset_nav_layout"
	| "save_nav_layout";

type ShellCommands = {
	[K in ShellCommand]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"] | Promise<Commands[K]["result"]>;
};

const SAVED_ON_ACCOUNT = {
	sections: [
		{
			hidden: ["chat"],
			id: "main",
			order: ["servers", "downloads", "custom", "chat", "account", "settings"],
		},
	],
	updatedAt: "2026-12-01T12:00:00.000Z",
	version: 1,
} as const;

export function createShellMock(scenarios: ReadonlySet<string>) {
	const deployed = !scenarios.has("nav-layout-404");
	let saved: unknown = scenarios.has("nav-layout-saved")
		? structuredClone(SAVED_ON_ACCOUNT)
		: null;
	const answer = () =>
		deployed
			? { deployed: true, launcher: saved }
			: { deployed: false, launcher: null };
	const commands: ShellCommands = {
		get_nav_layout: answer,
		open_custom_folder: () => null,
		open_devtools: () => null,
		open_link: ({ url }) => {
			window.open(url, "_blank", "noopener");
			return null;
		},
		open_logs_dir: () => null,
		quit_app: () => null,
		report_client_error: () => null,
		reset_nav_layout: () => {
			if (deployed) {
				saved = null;
			}
			return answer();
		},
		save_nav_layout: ({ layout }) => {
			if (deployed) {
				saved = layout;
			}
			return answer();
		},
	};
	return { commands };
}
