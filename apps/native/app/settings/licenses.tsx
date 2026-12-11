import { useMemo, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

import { licenseEntries, spdxLinks } from "@/lib/licenses";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

/** Settings → Open-source licenses: every third-party package in the app bundle. */
export default function LicensesScreen() {
	const entries = useMemo(() => licenseEntries(), []);
	const [open, setOpen] = useState<string | null>(null);
	return (
		<FlatList
			className="flex-1 bg-background"
			data={entries}
			keyExtractor={(e) => `${e.name}@${e.version}`}
			ListHeaderComponent={
				<Text className="px-4 pt-4 pb-2 text-muted text-sm">
					titan.tf includes the following open-source packages. Tap one to read
					its license.
				</Text>
			}
			renderItem={({ item }) => {
				const id = `${item.name}@${item.version}`;
				const expanded = open === id;
				return (
					<View className="border-border border-b">
						<Pressable
							accessibilityLabel={`${item.name} ${item.version}, ${item.license}`}
							accessibilityRole="button"
							accessibilityState={{ expanded }}
							className="px-4 py-3 active:opacity-60"
							onPress={() => setOpen(expanded ? null : id)}
						>
							<Text className="font-medium text-foreground">
								{item.name} {item.version}
							</Text>
							<Text className="text-muted text-xs">{item.license}</Text>
						</Pressable>
						{expanded ? (
							<Text
								className="px-4 pb-4 font-mono text-foreground text-xs"
								selectable
							>
								{item.texts.length > 0
									? item.texts.join("\n\n")
									: `The package ships no license file; the standard terms apply: ${spdxLinks(item.license).join(", ")}`}
							</Text>
						) : null}
					</View>
				);
			}}
		/>
	);
}
