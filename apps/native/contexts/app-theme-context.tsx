import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import type React from "react";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";
import { Uniwind, useUniwind } from "uniwind";
import type { ThemePreference } from "@/lib/theme-pref";
import {
	backgroundFor,
	loadThemePreference,
	saveThemePreference,
	statusBarStyle,
	toggledPreference,
} from "@/lib/theme-pref";

interface AppThemeContextType {
	currentTheme: string;
	isDark: boolean;
	isLight: boolean;
	/** The stored choice: follow the OS, or a fixed theme. */
	preference: ThemePreference;
	setPreference: (preference: ThemePreference) => void;
	toggleTheme: () => void;
}

const AppThemeContext = createContext<AppThemeContextType | undefined>(
	undefined
);

/** The current choice, once restored (see `restoreThemePreference`). */
let restored: ThemePreference = "system";
let restoring: Promise<ThemePreference> | null = null;

/**
 * Apply the stored theme choice (once per app start). The root layout awaits
 * this before hiding the splash screen, so a dark choice never flashes the
 * OS theme first.
 */
export function restoreThemePreference(): Promise<ThemePreference> {
	restoring ??= loadThemePreference(AsyncStorage).then((preference) => {
		restored = preference;
		Uniwind.setTheme(preference);
		return preference;
	});
	return restoring;
}

export const AppThemeProvider = ({
	children,
}: {
	children: React.ReactNode;
}) => {
	const { theme } = useUniwind();
	const [preference, setPreferenceState] = useState<ThemePreference>(
		() => restored
	);

	useEffect(() => {
		restoreThemePreference()
			.then(setPreferenceState)
			.catch(() => undefined);
	}, []);

	const isLight = theme === "light";
	const isDark = theme === "dark";

	const setPreference = useCallback((next: ThemePreference) => {
		restored = next;
		setPreferenceState(next);
		Uniwind.setTheme(next);
		saveThemePreference(AsyncStorage, next).catch(() => undefined);
	}, []);

	const toggleTheme = useCallback(() => {
		setPreference(toggledPreference(theme));
	}, [setPreference, theme]);

	useEffect(() => {
		// Android navigation bar / iOS root view behind the app's screens.
		SystemUI.setBackgroundColorAsync(backgroundFor(theme)).catch(
			() => undefined
		);
	}, [theme]);

	const value = useMemo(
		() => ({
			currentTheme: theme,
			isDark,
			isLight,
			preference,
			setPreference,
			toggleTheme,
		}),
		[theme, isLight, isDark, preference, setPreference, toggleTheme]
	);

	return (
		<AppThemeContext.Provider value={value}>
			{/* Status bar icons follow the in-app theme, not the OS one. */}
			<StatusBar style={statusBarStyle(theme)} />
			{children}
		</AppThemeContext.Provider>
	);
};

export function useAppTheme() {
	const context = useContext(AppThemeContext);
	if (!context) {
		throw new Error("useAppTheme must be used within AppThemeProvider");
	}
	return context;
}
