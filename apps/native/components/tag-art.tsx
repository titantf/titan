import { inkOn, TAG_FACE, tagWords } from "@hype/contracts/item-art";
import { Image, Text, View } from "react-native";

import tagShape from "@/assets/drawn/tag-shape.webp";
import tagTop from "@/assets/drawn/tag-top.webp";

// A name tag in one colour, out of two pictures that ship with the app and one
// or two lines of text (#1459). Nearly every row of the market is a name tag,
// and the same drawing as an svg (item-art.tsx) made that list slow to scroll.
// The pictures come from apps/web/scripts/item-art/app-tag.ts.

/** The side of the frame the places in @hype/contracts/item-art are for. */
const SIZE = 128;
/** From the top of a line to its baseline, as a part of the font size. */
const ASCENT = 0.928;
/** The words let 8% of the tag through, as on the website. */
const INK_ALPHA = "eb";

export function TagArt({
	fill,
	name,
	size,
}: {
	fill: string;
	name: string;
	size: number;
}) {
	const scale = size / SIZE;
	const words = tagWords(name);
	const whole = { height: size, position: "absolute", width: size } as const;
	return (
		<View
			importantForAccessibility="no-hide-descendants"
			style={{ height: size, width: size }}
		>
			<Image
				accessibilityIgnoresInvertColors
				fadeDuration={0}
				source={tagShape}
				style={whole}
				tintColor={fill}
			/>
			<Image
				accessibilityIgnoresInvertColors
				fadeDuration={0}
				source={tagTop}
				style={whole}
			/>
			<View
				style={[
					whole,
					{
						transform: [{ rotate: `${TAG_FACE.angle}deg` }],
						transformOrigin: [TAG_FACE.x * scale, TAG_FACE.y * scale, 0],
					},
				]}
			>
				{words.lines.map(({ text, y }) => (
					<Text
						allowFontScaling={false}
						key={y}
						numberOfLines={1}
						style={{
							color: `${inkOn(fill)}${INK_ALPHA}`,
							fontSize: words.size * scale,
							fontWeight: "800",
							includeFontPadding: false,
							left: (TAG_FACE.x - SIZE / 2) * scale,
							position: "absolute",
							textAlign: "center",
							top: (y - words.size * ASCENT) * scale,
							width: size,
						}}
					>
						{text}
					</Text>
				))}
			</View>
		</View>
	);
}
