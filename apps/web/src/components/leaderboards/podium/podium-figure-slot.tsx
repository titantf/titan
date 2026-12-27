import type { ReactNode } from "react";
import type { PodiumFigureMode, PodiumRank } from "./podium-model";
import "@/podium.css";

export { type PodiumFigureMode, podiumFigureMode } from "./podium-model";

/**
 * The box a podium figure stands in: square (the render worker's stills are
 * square, 256 px), sized per place by `.podium-slot` in podium.css, bottom of
 * the box on the plinth top. Whatever goes in fills the box; an `<img>` or a
 * `<canvas>` is drawn contained, feet at the bottom.
 *
 * How a page fills it (worn looks: components/worn-look):
 *
 * ```tsx
 * const mode = podiumFigureMode({ rank, isPhone, reducedMotion, has3D: Boolean(models) });
 * const still = <img alt="" src={avatar.url256} />;
 * const figure =
 *   mode === "live3d" ? (
 *     <WornLook3D fallback={still} models={models} />
 *   ) : mode === "still" ? (
 *     still
 *   ) : undefined; // "avatar": leave `figure` out, the podium shows the Steam standee
 *
 * <LeaderboardPodium entries={[{ rank, name, value, figure, avatarUrl, … }]} />
 * ```
 *
 * On a desktop with motion allowed all three places are live (WornLook3D
 * loads three.js only when it mounts and allows three figures per page);
 * every rank gets the still on a phone or with reduced motion. Decorative:
 * the place's name and value are read from the plaque, so the slot is hidden
 * from screen readers.
 */
export function PodiumFigureSlot({
	rank,
	mode,
	children,
}: {
	rank: PodiumRank;
	/** Optional, for styling and debugging (`data-mode`). */
	mode?: PodiumFigureMode;
	children: ReactNode;
}) {
	return (
		<span
			aria-hidden="true"
			className="podium-slot"
			data-mode={mode}
			data-podium-figure={rank}
		>
			{children}
		</span>
	);
}
