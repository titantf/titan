// Browser mock of the settings (src-tauri/src/settings.rs and
// account_settings.rs), split out of mock.ts. Scenario: `settings-on-site`
// (the theme and launch options were changed on titan.tf).
import { createNoticesMock } from "./mock-notices";
import type { Commands, Settings } from "./types";

type SettingsCommands = {
	[K in "get_settings" | "settings_ready" | "update_settings"]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"];
};

const MAX_CONCURRENCY = 16;
const MAX_LAUNCH_OPTIONS = 512;
const CONTROL_CHARS_RE = /\p{Cc}/u;

/** What the account holds in `settings-on-site`. */
const ON_SITE = { appearance: "light", launchOptions: "-novid -console" };

export function createSettingsMock(
	scenarios: ReadonlySet<string>,
	fail: (code: string, message: string) => Error,
	settings: Settings,
	emit: (event: "settings://changed", settings: Settings) => void
) {
	/** A sync: the account's values, except the ones kept on this PC. */
	const pull = () => {
		settings.appearance = ON_SITE.appearance;
		if (!settings.thisPcOnly?.includes("launchOptions")) {
			settings.launchOptions = ON_SITE.launchOptions;
		}
		emit("settings://changed", structuredClone(settings));
	};
	let asked = !scenarios.has("settings-on-site");

	/** Same validation as `Settings::apply` (siteUrl is not patchable). */
	const checkOptions = (options: string) => {
		if (options.length > MAX_LAUNCH_OPTIONS) {
			throw fail("INVALID", "Those launch options are too long.");
		}
		if (CONTROL_CHARS_RE.test(options)) {
			throw fail(
				"INVALID",
				"Those launch options have a character TF2 can't read."
			);
		}
		return options.trim();
	};

	const commands: SettingsCommands = {
		get_settings: () => {
			if (!asked) {
				asked = true;
				setTimeout(pull, 400);
			}
			return settings;
		},
		settings_ready: () => settings,
		update_settings: ({ patch }) => {
			if (patch.launchOptions !== undefined) {
				settings.launchOptions = checkOptions(patch.launchOptions);
			}
			if (patch.concurrency !== undefined) {
				settings.concurrency = Math.min(
					MAX_CONCURRENCY,
					Math.max(1, Math.round(patch.concurrency))
				);
			}
			const {
				autoUpdateContent,
				closeToTray,
				linkHandler,
				tf2Path,
				windowsNotifications,
			} = patch;
			Object.assign(
				settings,
				autoUpdateContent === undefined ? null : { autoUpdateContent },
				closeToTray === undefined ? null : { closeToTray },
				linkHandler === undefined ? null : { linkHandler },
				tf2Path === undefined ? null : { tf2Path },
				windowsNotifications === undefined ? null : { windowsNotifications }
			);
			settings.appearance =
				patch.appearance ?? settings.appearance ?? patch.localAppearance;
			if (patch.thisPcOnly !== undefined) {
				settings.thisPcOnly = patch.thisPcOnly;
				if (scenarios.has("settings-on-site")) {
					setTimeout(pull, 200);
				}
			}
			return settings;
		},
	};
	return {
		commands: { ...commands, ...createNoticesMock(scenarios).commands },
	};
}
