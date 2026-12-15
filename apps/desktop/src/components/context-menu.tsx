/**
 * The launcher's right-click menu (issue #568): one menu for the whole app,
 * a lifted card with an icon per row and the branched menu's accent marker on
 * the highlighted one. Elements with a menu of their own (servers, packs, chat
 * messages, sidebar items, custom-folder entries) pass their rows through
 * `useContextMenu`; everywhere else gets the global menu (text rows, Back,
 * Forward, Reload, Inspect in dev builds). A row's shortcut works with the
 * menu open and, through `menuKeys`, on the element itself.
 *
 * Keyboard: Shift+F10 or the Menu key opens it at the focused element, the
 * arrow keys, Home and End move, Enter or Space picks, Esc or Tab closes.
 */
import { useQueryClient } from "@tanstack/react-query";
import type {
	KeyboardEvent as ReactKeyboardEvent,
	MouseEvent as ReactMouseEvent,
	ReactNode,
} from "react";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";

import type { MenuEntry } from "../lib/context-menu";
import {
	edgeIndex,
	elementEntries,
	globalEntries,
	isAction,
	pageEntries,
	placeMenu,
	stepIndex,
} from "../lib/context-menu";
import { ariaKeys, keysLabel, matchesKeys, runKeys } from "../lib/menu-keys";
import { IS_MAC, readTarget, textActions } from "../lib/menu-target";
import { goBack, goForward, useHistoryPlace } from "../lib/nav-history";
import { call, isTauri } from "../lib/tauri";
import "./context-menu.css";

interface MenuState {
	entries: MenuEntry[];
	/** A fresh menu each time one opens (its highlight starts over). */
	id: number;
	/** Opened from the keyboard: the first row starts highlighted. */
	keyboard: boolean;
	/** Where focus goes back to when the menu closes. */
	restore: HTMLElement | null;
	/** What the menu is for, e.g. the server's name (its accessible name). */
	title?: string;
	x: number;
	y: number;
}

type Open = (state: MenuState) => void;

const MenuContext = createContext<Open | null>(null);

let menuIds = 0;

/** When the keyboard last opened a menu: the engine's own contextmenu for that key press is dropped. */
let keyboardOpenedAt = Number.NEGATIVE_INFINITY;

/**
 * Turns off the webview's own menu (WebView2 on Windows, WebKitGTK, WKWebView)
 * for the whole document. Call before anything renders.
 *
 * Why a DOM listener and not the WebView2 setting: Tauri v2 has no option
 * for it. Wry has `WebViewBuilderExtWindows::with_default_context_menus`
 * since 0.50.5 (https://v2.tauri.app/release/wry/v0.50.5,
 * https://docs.rs/wry/latest/src/wry/lib.rs.html) but tauri-runtime's
 * `WebviewAttributes` does not pass it through
 * (https://docs.rs/tauri-runtime/latest/src/tauri_runtime/webview.rs.html),
 * and it would cover Windows only. A cancelled `contextmenu` event stops the
 * default menu in every engine (HTML spec: the context menu is the event's
 * default action; WebView2 shows its menu only for uncancelled events,
 * https://learn.microsoft.com/microsoft-edge/webview2/how-to/context-menus),
 * and the same event opens our menu, so one listener does both. It runs in
 * the capture phase on the document, before any element can stop the event.
 */
export function blockNativeMenu() {
	document.addEventListener(
		"contextmenu",
		(event) => {
			event.preventDefault();
			if (event.isTrusted && performance.now() - keyboardOpenedAt < 500) {
				event.stopImmediatePropagation();
			}
		},
		{ capture: true }
	);
}

/** Opens the menu at the focused element, as a right-click there would. */
function openFromKeyboard(event: KeyboardEvent) {
	const isMenuKey =
		event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
	if (!isMenuKey || document.querySelector(".ctx-menu")) {
		return;
	}
	event.preventDefault();
	const target =
		document.activeElement instanceof HTMLElement
			? document.activeElement
			: document.body;
	const rect = target.getBoundingClientRect();
	keyboardOpenedAt = performance.now();
	target.dispatchEvent(
		new MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			clientX: rect.left + Math.min(rect.width / 2, 24),
			clientY: Math.min(rect.bottom, window.innerHeight - 8),
		})
	);
}

function stateFor(
	event: MouseEvent,
	entries: MenuEntry[],
	title?: string
): MenuState {
	const active = document.activeElement;
	menuIds += 1;
	return {
		entries,
		id: menuIds,
		keyboard: !event.isTrusted,
		restore:
			active instanceof HTMLElement && active !== document.body ? active : null,
		title,
		x: event.clientX,
		y: event.clientY,
	};
}

function MenuSurface({
	menu,
	onClose,
}: {
	menu: MenuState;
	onClose: (restoreFocus: boolean) => void;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const { entries } = menu;
	const [active, setActive] = useState(() =>
		menu.keyboard ? edgeIndex(entries, false) : -1
	);
	const [position, setPosition] = useState<{
		left: number;
		top: number;
	} | null>(null);

	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) {
			return;
		}
		const { height, width } = el.getBoundingClientRect();
		setPosition(
			placeMenu(
				{ x: menu.x, y: menu.y },
				{ height, width },
				{ height: window.innerHeight, width: window.innerWidth }
			)
		);
	}, [menu.x, menu.y]);

	// Focus follows the highlighted row; with none, the menu itself.
	useEffect(() => {
		if (!position) {
			return;
		}
		const root = ref.current;
		const row =
			active >= 0
				? root?.querySelector<HTMLElement>(`[data-index="${active}"]`)
				: null;
		(row ?? root)?.focus({ preventScroll: true });
	}, [active, position]);

	useEffect(() => {
		const outside = (event: Event) => {
			if (!ref.current?.contains(event.target as Node)) {
				onClose(false);
			}
		};
		const closeAll = () => onClose(false);
		document.addEventListener("pointerdown", outside, true);
		document.addEventListener("scroll", outside, true);
		window.addEventListener("resize", closeAll);
		window.addEventListener("blur", closeAll);
		return () => {
			document.removeEventListener("pointerdown", outside, true);
			document.removeEventListener("scroll", outside, true);
			window.removeEventListener("resize", closeAll);
			window.removeEventListener("blur", closeAll);
		};
	}, [onClose]);

	const pick = (index: number) => {
		const entry = entries[index];
		if (!(entry && isAction(entry)) || entry.disabled) {
			return;
		}
		onClose(true);
		entry.run();
	};

	/** The row whose shortcut was pressed. */
	const ownKey = (event: ReactKeyboardEvent) =>
		entries.findIndex(
			(e) =>
				isAction(e) &&
				e.keys !== undefined &&
				matchesKeys(e.keys, event, IS_MAC)
		);

	const onKeyDown = (event: ReactKeyboardEvent) => {
		switch (event.key) {
			case "ArrowDown":
				setActive((i) => stepIndex(entries, i, 1));
				break;
			case "ArrowUp":
				setActive((i) => stepIndex(entries, i, -1));
				break;
			case "Home":
			case "End":
				setActive(edgeIndex(entries, event.key === "End"));
				break;
			case "Enter":
			case " ":
				// With nothing highlighted, Enter is the first row's own key.
				pick(active >= 0 ? active : ownKey(event));
				break;
			case "Escape":
			case "Tab":
				onClose(true);
				break;
			default: {
				const index = ownKey(event);
				if (index < 0) {
					return;
				}
				pick(index);
			}
		}
		event.preventDefault();
		event.stopPropagation();
	};

	return (
		<div
			aria-label={menu.title ?? "Menu"}
			className="ctx-menu"
			data-placed={position ? "" : undefined}
			onContextMenu={(event) => event.stopPropagation()}
			onKeyDown={onKeyDown}
			ref={ref}
			role="menu"
			style={{ left: position?.left ?? menu.x, top: position?.top ?? menu.y }}
			tabIndex={-1}
		>
			{entries.map((entry, index) =>
				isAction(entry) ? (
					<button
						aria-disabled={entry.disabled || undefined}
						aria-keyshortcuts={
							entry.keys ? ariaKeys(entry.keys, IS_MAC) : undefined
						}
						className="ctx-menu__item"
						data-active={index === active ? "" : undefined}
						data-danger={entry.danger ? "" : undefined}
						data-index={index}
						key={entry.id}
						onClick={() => pick(index)}
						onPointerMove={() => {
							if (!entry.disabled && index !== active) {
								setActive(index);
							}
						}}
						role="menuitem"
						tabIndex={-1}
						type="button"
					>
						<entry.icon aria-hidden="true" className="ctx-menu__icon" />
						<span className="ctx-menu__label">{entry.label}</span>
						{entry.keys ? (
							<span aria-hidden="true" className="ctx-menu__keys">
								{keysLabel(entry.keys, IS_MAC)}
							</span>
						) : null}
					</button>
				) : (
					<hr className="ctx-menu__sep" key={entry.id} />
				)
			)}
		</div>
	);
}

/** Mount once around the app: draws the open menu and opens the global one. */
export function ContextMenuProvider({ children }: { children: ReactNode }) {
	const [menu, setMenu] = useState<MenuState | null>(null);
	const client = useQueryClient();
	const historyPlace = useHistoryPlace();
	// The global listener reads the latest history place without re-binding.
	const placeRef = useRef(historyPlace);
	const menuRef = useRef(menu);
	useEffect(() => {
		placeRef.current = historyPlace;
		menuRef.current = menu;
	});

	const close = useCallback((restoreFocus: boolean) => {
		if (restoreFocus) {
			menuRef.current?.restore?.focus({ preventScroll: true });
		}
		setMenu(null);
	}, []);

	useEffect(() => {
		const page = () => ({
			back: goBack,
			canGoBack: placeRef.current.canGoBack,
			canGoForward: placeRef.current.canGoForward,
			forward: goForward,
			inspect:
				import.meta.env.DEV && isTauri()
					? () => {
							call("open_devtools").catch(() => undefined);
						}
					: undefined,
			reload: () => {
				client.invalidateQueries();
			},
		});
		const onMenu = (event: MouseEvent) => {
			const snapshot = readTarget(event.target as Element | null);
			setMenu(
				stateFor(
					event,
					globalEntries(snapshot.target, textActions(snapshot), page(), IS_MAC)
				)
			);
		};
		// Back, Forward and Reload by key. Reload fetches everything again, so
		// the webview must not reload the app itself on Ctrl+R.
		const onKey = (event: KeyboardEvent) => {
			openFromKeyboard(event);
			if (
				!(event.defaultPrevented || menuRef.current) &&
				runKeys(pageEntries(page(), IS_MAC), event, IS_MAC)
			) {
				event.preventDefault();
			}
		};
		document.addEventListener("contextmenu", onMenu);
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("contextmenu", onMenu);
			document.removeEventListener("keydown", onKey, true);
		};
	}, [client]);

	return (
		<MenuContext.Provider value={setMenu}>
			{children}
			{menu
				? createPortal(
						<MenuSurface key={menu.id} menu={menu} onClose={close} />,
						document.body
					)
				: null}
		</MenuContext.Provider>
	);
}

/**
 * An element's own right-click menu: `menuFor(rows, title)` is its
 * `onContextMenu`. Rows are built on open, so they see the latest state; the
 * text rows for what is under the pointer (a selection, a link) follow them.
 */
export function useContextMenu() {
	const open = useContext(MenuContext);
	return useMemo(
		() =>
			(rows: () => MenuEntry[], title?: string) =>
			(event: ReactMouseEvent) => {
				if (!open) {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
				const snapshot = readTarget(event.target as Element);
				const entries = elementEntries(
					rows(),
					snapshot.target,
					textActions(snapshot)
				);
				open(stateFor(event.nativeEvent, entries, title));
			},
		[open]
	);
}

/** Where a key types text, so it is never a row's shortcut. */
const TYPING = "input, textarea, select, [contenteditable='true']";

/**
 * The `onKeyDown` that goes with `menuFor`: the same rows' shortcuts (Ctrl C,
 * F, Del, Alt and the arrows) while focus is anywhere on the element. Enter
 * stays with the focused button, and Ctrl C with selected text.
 */
export const menuKeys =
	(rows: () => MenuEntry[]) => (event: ReactKeyboardEvent) => {
		const target = event.target as Element;
		if (
			event.defaultPrevented ||
			event.key === "Enter" ||
			// React also bubbles keys from dialogs opened by the element.
			!event.currentTarget.contains(target) ||
			target.closest(TYPING) ||
			(event.ctrlKey && window.getSelection()?.toString())
		) {
			return;
		}
		if (runKeys(rows(), event, IS_MAC)) {
			event.preventDefault();
			event.stopPropagation();
		}
	};
