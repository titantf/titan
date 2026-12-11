// Theme state for the SPA (replaces next-themes, whose provider renders an
// inline <script> that React never runs in a client-only root and logs as an
// error). `public/theme-init.js` applies the saved theme before first paint.
import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "theme";
const DEFAULT_THEME: Theme = "dark";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function readStored(): Theme {
	try {
		const value = localStorage.getItem(STORAGE_KEY);
		return value === "light" || value === "dark" || value === "system"
			? value
			: DEFAULT_THEME;
	} catch {
		return DEFAULT_THEME;
	}
}

export function resolveTheme(theme: Theme, systemDark: boolean): ResolvedTheme {
	if (theme === "system") {
		return systemDark ? "dark" : "light";
	}
	return theme;
}

let current: Theme = readStored();
const subscribers = new Set<() => void>();

const prefersDark = () => window.matchMedia(DARK_QUERY).matches;

function apply() {
	const resolved = resolveTheme(current, prefersDark());
	const root = document.documentElement;
	root.classList.toggle("dark", resolved === "dark");
	root.classList.toggle("light", resolved === "light");
	root.style.colorScheme = resolved;
	for (const notify of subscribers) {
		notify();
	}
}

export function setTheme(next: Theme) {
	current = next;
	try {
		localStorage.setItem(STORAGE_KEY, next);
	} catch {
		// Not persisted (storage unavailable); still applied.
	}
	apply();
}

function subscribe(notify: () => void) {
	subscribers.add(notify);
	const media = window.matchMedia(DARK_QUERY);
	const onChange = () => {
		if (current === "system") {
			apply();
		}
	};
	media.addEventListener("change", onChange);
	return () => {
		subscribers.delete(notify);
		media.removeEventListener("change", onChange);
	};
}

const snapshot = () => `${current}:${resolveTheme(current, prefersDark())}`;

/** Current theme, the theme actually shown and a setter. */
export function useTheme() {
	const value = useSyncExternalStore(subscribe, snapshot);
	const [theme, resolved] = value.split(":") as [Theme, ResolvedTheme];
	return { resolvedTheme: resolved, setTheme, theme };
}

/** Applies the stored theme (call once at startup). */
export function initTheme() {
	apply();
}
