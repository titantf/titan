// Browser mock of offline mode (src-tauri/src/offline.rs, #1380). Scenarios:
// - `offline`, `titan-down`: titan.tf can't be reached, or says it is broken;
//   the saved servers, packs and account still show;
// - `nothing-saved`: with either, there is no saved copy;
// - `back-online`: the next check finds titan.tf again;
// - `packs-down`: only the pack list can't be read, until `window.packsBack()`.
import type { ConnectionView, Reach } from "./connection";
import type { CommandName, Events } from "./types";

const SAVED_AT = Date.parse("2026-12-16T12:00:00Z");
const OFFLINE =
	"Can't reach titan.tf right now. Check your internet and try again.";

/** Answered from the saved copy while there is one. */
const SAVED = new Set<CommandName>(["get_account", "list_servers"]);
/** Nothing to show or do without titan.tf. */
const NEEDS_TITAN = new Set<CommandName>([
	"answer_age",
	"chat_channels",
	"chat_delete",
	"chat_emotes",
	"chat_messages",
	"chat_open",
	"chat_send",
	"get_nav_layout",
	"get_notice_settings",
	"get_notifications",
	"install_content_pack",
	"list_sessions",
	"live_events",
	"mark_notifications_read",
	"revoke_other_sessions",
	"revoke_session",
	"save_nav_layout",
	"save_notice_settings",
	"start_sign_in",
]);

export function createConnectionMock(
	scenarios: ReadonlySet<string>,
	emit: <E extends keyof Events>(event: E, payload: Events[E]) => void,
	fail: (code: string, message: string) => Error
) {
	const saved = !scenarios.has("nothing-saved");
	let state: Reach = "online";
	if (scenarios.has("titan-down")) {
		state = "down";
	} else if (scenarios.has("offline")) {
		state = "offline";
	}
	let packsDown = scenarios.has("packs-down");
	if (typeof window !== "undefined") {
		Object.assign(window, {
			packsBack: () => {
				packsDown = false;
			},
		});
	}
	const view = (): ConnectionView => ({
		state,
		updatedAt: state !== "online" && saved ? SAVED_AT : null,
	});
	return {
		commands: {
			connection_status: ({ check }: { check: boolean }) => {
				if (check && state !== "online" && scenarios.has("back-online")) {
					state = "online";
					emit("connection://changed", view());
				}
				return view();
			},
		},
		/** Throws what Rust answers for `command` while titan.tf is away. */
		guard: (command: CommandName) => {
			const lost = NEEDS_TITAN.has(command) || (SAVED.has(command) && !saved);
			if (state !== "online" && lost) {
				throw fail("OFFLINE", OFFLINE);
			}
		},
		/** `offlineReason` of the pack list. */
		reason: () => (state === "online" && !packsDown ? null : OFFLINE),
		reachable: () => state === "online",
	};
}
