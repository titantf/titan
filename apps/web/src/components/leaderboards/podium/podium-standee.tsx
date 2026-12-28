import { titanLook } from "@hype/contracts/avatar-look";
import dynamic from "next/dynamic";
import type { CSSProperties } from "react";
import { ClassIcon } from "@/components/core/class-icon";
import { BackdropArt, TeamWall } from "@/components/flair/art";
import { smallAvatar } from "@/lib/avatar";
import { classAvatar, isTfClass } from "@/lib/class-avatar";
import { optionalPart } from "@/lib/optional-part";
import "@/podium.css";

const LookMotion = dynamic(
	() =>
		optionalPart(
			import("@/components/flair/look-motion").then((m) => m.LookMotion)
		),
	{ loading: () => null }
);

/**
 * A cardboard standee on the plinth: the picture in a metal rim on a little
 * stand, with a team stripe when the team is known. The picture is the avatar
 * (a Steam avatar or a worn still), else the icon of the class they play, else
 * the placeholder silhouette (picked from the name). A Titan 3D avatar in a
 * pose that moves plays on the card (#1996). Decorative: the plaque carries the
 * words. It is the largest picture of its page, so it loads before the code.
 */
export function PodiumStandee({
	avatarUrl,
	name,
	team,
	tf2Class,
}: {
	avatarUrl?: string | null;
	name: string;
	team?: "red" | "blu" | null;
	tf2Class?: string | null;
}) {
	// Steam's grey question mark counts as no picture (lib/avatar.ts).
	const src = smallAvatar(avatarUrl) ? avatarUrl : undefined;
	return (
		<span aria-hidden="true" className="podium-standee">
			<span className="podium-card" data-team={team ?? undefined}>
				<span className="podium-card-face">
					{src ? (
						<Print src={src} />
					) : (
						<Stand name={name} tf2Class={tf2Class} />
					)}
				</span>
			</span>
			<span className="podium-foot" />
		</span>
	);
}

/** The picture on the card; a moving one plays before its own backdrop. */
function Print({ src }: { src: string }) {
	const look = titanLook(src);
	const still = (
		// biome-ignore lint/performance/noImgElement: a remote avatar or worn still at a fixed size; next/image adds nothing here.
		<img
			alt=""
			decoding="async"
			fetchPriority="high"
			height={184}
			src={src}
			width={184}
		/>
	);
	return look?.motion ? (
		<span className="podium-print">
			<TeamWall team={look.team} />
			{look.backdrop ? <BackdropArt id={look.backdrop} /> : null}
			{still}
			<LookMotion context="profile" motion={look.motion} />
		</span>
	) : (
		still
	);
}

/** On a TF2 paint: the class given, else the placeholder every player without a picture gets. */
function Stand({ name, tf2Class }: { name: string; tf2Class?: string | null }) {
	const { tfClass, tones } = classAvatar(name);
	const given = tf2Class?.toLowerCase() ?? "";
	return (
		<span
			className="podium-silhouette"
			style={
				{
					"--lit": tones.lit,
					background: `radial-gradient(80% 70% at 50% 30%, ${tones.glow}, ${tones.base} 55%, ${tones.edge})`,
					color: tones.ink,
				} as CSSProperties
			}
		>
			{isTfClass(given) ? (
				<span className="grid size-full place-items-center">
					<ClassIcon
						className="size-1/2 max-h-12 max-w-12 object-contain"
						onDark
						tfClass={given}
					/>
				</span>
			) : (
				<svg aria-hidden="true" focusable="false">
					<use href={`/avatars/class/${tfClass}.svg#s`} />
				</svg>
			)}
		</span>
	);
}
