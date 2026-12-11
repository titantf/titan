import { View } from "react-native";

import { SectionTitle, Segmented } from "@/components/ui";
import { useAppTheme } from "@/contexts/app-theme-context";
import type { ThemePreference } from "@/lib/theme-pref";
import { THEME_LABEL, THEME_PREFERENCES } from "@/lib/theme-pref";

/** System / Light / Dark — kept across restarts (lib/theme-pref.ts). */
export function AppearanceSection() {
	const { preference, setPreference } = useAppTheme();
	return (
		<>
			<SectionTitle>Appearance</SectionTitle>
			<View className="px-4">
				<Segmented<ThemePreference>
					onChange={setPreference}
					options={THEME_PREFERENCES.map((value) => ({
						label: THEME_LABEL[value],
						value,
					}))}
					value={preference}
				/>
			</View>
		</>
	);
}
