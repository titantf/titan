// Browser mock of the settings (src-tauri/src/settings.rs and
// account_settings.rs), split out of mock.ts. Scenarios: `theme-save-fails`
// (the first theme picked is not saved) and `settings-on-site`
// (the theme and launch options were changed on titan.tf). There, a window
// event `mock:account` with `{ appearance }` is the player changing the theme on
// titan.tf, and coming back to the launcher. TF2's own settings are in
// mock-game-settings.ts.
import { createGameSettingsMock } from "./mock-game-settings";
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
	const synced = scenarios.has("settings-on-site");
	const account = { ...ON_SITE };
	/** A sync: the account's values, except the ones kept on this PC. */
	const pull = () => {
		settings.appearance = account.appearance;
		if (!settings.thisPcOnly?.includes("launchOptions")) {
			settings.launchOptions = account.launchOptions;
		}
		emit("settings://changed", structuredClone(settings));
	};
	let asked = !synced;
	if (synced) {
		window.addEventListener("mock:account", (event) => {
			Object.assign(account, (event as CustomEvent<typeof account>).detail);
			pull();
		});
	}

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

	let themeFails = scenarios.has("theme-save-fails");
	const pickTheme = ({
		appearance,
		localAppearance,
	}: Commands["update_settings"]["args"]["patch"]) => {
		if (appearance && themeFails) {
			themeFails = false;
			throw fail("IO", "The settings couldn't be saved. Try again.");
		}
		// As Rust: a pick here goes to the account, or the next sync undoes it.
		if (appearance) {
			account.appearance = appearance;
		}
		settings.appearance = appearance ?? settings.appearance ?? localAppearance;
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
			pickTheme(patch);
			if (patch.thisPcOnly !== undefined) {
				settings.thisPcOnly = patch.thisPcOnly;
				if (synced) {
					setTimeout(pull, 200);
				}
			}
			return settings;
		},
	};
	return {
		commands: {
			...commands,
			...createGameSettingsMock(scenarios, fail, settings),
			...createNoticesMock(scenarios).commands,
		},
	};
}
