// The /rank card: who the player is, where they stand and their numbers.
import { cleanName, countryCode, num } from "../text";
import type { CardAssets, CardSpec } from "./frame";
import { flagImage, header, label, page } from "./frame";
import type { CardNode } from "./h";
import { h, img } from "./h";
import { COLORS, FONT } from "./theme";

export const RANK_CARD_HEIGHT = 400;
const AVATAR = 116;

type RankSpec = Extract<CardSpec, { kind: "rank" }>;

/** The avatar, or the first letter of the name on a tile when there is none. */
function avatar(assets: CardAssets, name: string): CardNode {
	if (assets.avatar) {
		return img(assets.avatar, AVATAR, AVATAR, {
			borderRadius: 22,
			objectFit: "cover",
		});
	}
	return h(
		{
			alignItems: "center",
			backgroundColor: COLORS.secondary,
			border: `1px solid ${COLORS.border}`,
			borderRadius: 22,
			color: COLORS.brand,
			fontFamily: FONT.display,
			fontSize: 52,
			fontWeight: 800,
			height: AVATAR,
			justifyContent: "center",
			width: AVATAR,
		},
		[...name][0]?.toUpperCase() ?? "?"
	);
}

function stat(name: string, value: string): CardNode {
	return h(
		{
			backgroundColor: COLORS.secondary,
			borderRadius: 16,
			flexBasis: 0,
			flexDirection: "column",
			flexGrow: 1,
			gap: 6,
			padding: "14px 16px",
		},
		label(name, { fontSize: 12 }),
		h(
			{
				color: COLORS.foreground,
				fontFamily: FONT.display,
				fontSize: 24,
				fontWeight: 800,
			},
			value
		)
	);
}

export function rankCard(spec: RankSpec, assets: CardAssets): CardNode {
	const p = spec.player;
	const name = cleanName(p.name) || "Unnamed";
	const code = countryCode(p.country?.code);
	const place =
		p.country && p.rank.country !== null
			? `#${num(p.rank.country)} in ${cleanName(p.country.name)}`
			: null;
	const right = p.private
		? h(
				{
					backgroundColor: COLORS.secondary,
					borderRadius: 999,
					padding: "6px 12px",
				},
				label("Private profile · only you see this", { fontSize: 12 })
			)
		: label(spec.site, { letterSpacing: 0.5, textTransform: "none" });

	return page(
		RANK_CARD_HEIGHT,
		header(right),
		h(
			{ alignItems: "center", gap: 24, marginTop: 26 },
			avatar(assets, name),
			h(
				{ flexDirection: "column", flexGrow: 1, gap: 10, minWidth: 0 },
				h(
					{
						color: COLORS.foreground,
						fontSize: 40,
						fontWeight: 700,
						lineHeight: 1.1,
						maxWidth: 400,
						overflow: "hidden",
						textOverflow: "ellipsis",
						whiteSpace: "nowrap",
					},
					name
				),
				place
					? h(
							{
								alignItems: "center",
								color: COLORS.mutedForeground,
								fontSize: 19,
								fontWeight: 500,
								gap: 10,
							},
							flagImage(assets, code, 27),
							place
						)
					: null
			),
			h(
				{ alignItems: "flex-end", flexDirection: "column", gap: 2 },
				label("Rank"),
				h(
					{
						color: COLORS.brand,
						fontFamily: FONT.display,
						fontSize: 52,
						fontWeight: 800,
						lineHeight: 1.05,
					},
					`#${num(p.rank.overall)}`
				),
				h(
					{ color: COLORS.mutedForeground, fontSize: 16, fontWeight: 500 },
					`of ${num(p.rank.total)} players`
				)
			)
		),
		h(
			{ gap: 12, marginTop: "auto" },
			stat("Level", num(p.level)),
			stat("XP", num(p.score)),
			stat("Kills", num(p.kills)),
			stat("Deaths", num(p.deaths)),
			stat("KDR", p.kdr.toFixed(2))
		)
	);
}
