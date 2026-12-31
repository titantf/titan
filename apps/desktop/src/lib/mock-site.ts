// Browser mock of the titan.tf page inside the window (src-tauri/src/
// site_view.rs): a plain box where the native view would be. Scenarios:
// - `site-offline`: titan.tf can't be reached;
// - `site-lost`: it opens, but titan.tf is gone from the first Reload until
//   `window.siteBack()`. `data-mock-opens` counts how often it was opened;
// - `site-redirect`: the page goes to another site before it shows;
// - `site-sign-in`: the page asks to sign in;
// - `site-join`, `site-join-other`: it asks to join a listed server, or one
//   that isn't in the list. Joined addresses are kept in `data-mock-joined`.
import { mockServers } from "./mock-servers";
import type { Commands, Events, SiteArea } from "./types";

type SiteCommand =
	| "site_reachable"
	| "site_view_back"
	| "site_view_browser"
	| "site_view_close"
	| "site_view_open"
	| "site_view_place"
	| "site_view_reload"
	| "site_view_theme";

type SiteCommands = {
	[K in SiteCommand]: (args: Commands[K]["args"]) => Commands[K]["result"];
};

const TITLES: Record<string, string> = {
	"/activity": "Home · Titan",
	"/servers": "Play · titan.tf",
	"/weare": "We Are Titan · Titan",
};
/** A page has one title, whatever part of it (`/weare#submit`) is open. */
const titleOf = (path: string) => TITLES[path.split("#")[0] ?? path];

export function createSiteMock(
	scenarios: ReadonlySet<string>,
	emit: <E extends keyof Events>(event: E, payload: Events[E]) => void,
	reachable: () => boolean
) {
	let box: HTMLElement | null = null;
	let gone = false;
	let back = false;
	if (typeof window !== "undefined") {
		Object.assign(window, {
			siteBack: () => {
				gone = false;
				back = true;
			},
		});
	}
	const load = (path: string) => {
		emit("site://loading", true);
		setTimeout(() => {
			if (!box) {
				return;
			}
			if (scenarios.has("site-redirect")) {
				emit("site://failed", "example.com");
				return;
			}
			emit("site://title", titleOf(path) ?? "Scrap Baron's Profile · Titan");
			emit("site://loading", false);
			if (scenarios.has("site-sign-in")) {
				emit("site://sign-in", null);
			}
			if (scenarios.has("site-join")) {
				emit("site://connect", mockServers[0]?.address ?? "");
			}
			if (scenarios.has("site-join-other")) {
				emit("site://connect", "198.51.100.7:27015");
			}
		}, 200);
	};
	const place = (area: SiteArea | null) => {
		if (!box) {
			return;
		}
		box.hidden = area === null;
		if (area) {
			const { height, width, x, y } = area;
			box.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${width}px;height:${height}px;border:1px dashed;padding:1rem`;
		}
	};
	const commands: SiteCommands = {
		site_reachable: () =>
			!(scenarios.has("site-offline") || gone) && reachable(),
		site_view_back: () => false,
		site_view_browser: () => null,
		site_view_close: () => {
			box?.remove();
			box = null;
			return null;
		},
		site_view_open: ({ path }) => {
			if (!box) {
				box = document.createElement("div");
				box.hidden = true;
				box.dataset.mockSite = "";
				document.body.append(box);
			}
			box.dataset.mockSite = path;
			box.dataset.mockOpens = String(Number(box.dataset.mockOpens ?? 0) + 1);
			box.textContent = `titan.tf${path}`;
			load(path);
			return null;
		},
		site_view_place: ({ area }) => {
			place(area);
			return null;
		},
		site_view_reload: () => {
			gone = scenarios.has("site-lost") && !back;
			load(box?.dataset.mockSite ?? "");
			return null;
		},
		site_view_theme: () => null,
	};
	return { commands };
}
