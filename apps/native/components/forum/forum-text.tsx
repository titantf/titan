import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { hasSpoiler, htmlToText } from "@/lib/format";

/** The text of a post. A spoiler stays hidden until the reader asks for it. */
export function ForumText({
	className,
	html,
	numberOfLines,
}: {
	className: string;
	html: string;
	numberOfLines?: number;
}) {
	const [shown, setShown] = useState(false);
	return (
		<View className="gap-1">
			<Text className={className} numberOfLines={numberOfLines} selectable>
				{htmlToText(html, { spoilers: shown })}
			</Text>
			{hasSpoiler(html) ? (
				<Pressable
					accessibilityRole="button"
					className="min-h-11 justify-center self-start active:opacity-60"
					onPress={() => setShown(!shown)}
				>
					<Text className="font-medium text-muted text-xs">
						{shown ? "Hide spoiler" : "Show spoiler"}
					</Text>
				</Pressable>
			) : null}
		</View>
	);
}
