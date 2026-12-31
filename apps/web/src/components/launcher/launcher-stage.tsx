import { cn } from "@hype/ui/lib/utils";
import { type ComponentProps, type ReactNode, useId } from "react";

import { Settled } from "@/components/site/settled";

import "./launcher-stage.css";
import { LAUNCHER_COPY } from "./launcher-copy";
import { LAUNCHER_SHOT, launcherShotSrc } from "./launcher-shot";

/**
 * The one button of a launcher banner, in the stage's own colours. Its icon
 * side is set too: the button's own `has-data` padding (for a small button)
 * would win over `px-6` there.
 */
export const STAGE_BUTTON =
	"h-12 bg-(--button) px-6 text-(--button-ink) text-base hover:bg-(--button)/85 has-data-[icon=inline-start]:pl-5";

/** The launcher's real window; the words beside it say what it is. */
function StageWindow({ first }: { first: boolean }) {
	return (
		<div aria-hidden="true" className="launcher-stage-scene">
			<div className="launcher-stage-window">
				<Settled>
					{/* biome-ignore lint/performance/noImgElement: a static picture with its own srcset; next/image adds nothing here. */}
					<img
						alt=""
						decoding="async"
						draggable={false}
						fetchPriority={first ? "high" : undefined}
						height={LAUNCHER_SHOT.height}
						loading={first ? "eager" : "lazy"}
						sizes={LAUNCHER_SHOT.sizes}
						src={launcherShotSrc(900)}
						srcSet={LAUNCHER_SHOT.widths
							.map((width) => `${launcherShotSrc(width)} ${width}w`)
							.join(", ")}
						width={LAUNCHER_SHOT.width}
					/>
				</Settled>
			</div>
		</div>
	);
}

/**
 * The Titan Launcher banner (#1433): a headline, one line, one button and the
 * app's real window leaning in from the edge, lit from behind. It follows its
 * own width, so the wide banner, a card in a column and the phone version are
 * this one component; `--stage-height` sets how tall the wide form is.
 */
export function LauncherStage({
	action,
	className,
	first = false,
	...props
}: Omit<ComponentProps<"section">, "children"> & {
	action: ReactNode;
	/** At the top of its page: the window loads with the page, before the rest. */
	first?: boolean;
}) {
	const titleId = useId();
	return (
		<section
			{...props}
			aria-labelledby={titleId}
			className={cn("launcher-stage", className)}
		>
			<div aria-hidden="true" className="launcher-stage-light" />
			<div className="launcher-stage-body">
				<div className="launcher-stage-words">
					<p className="font-bold text-[15px]">{LAUNCHER_COPY.eyebrow}</p>
					<h2
						className="launcher-stage-title font-display font-extrabold uppercase"
						id={titleId}
					>
						{LAUNCHER_COPY.title}
					</h2>
					<p className="mt-3 max-w-[36ch] text-base leading-snug">
						{LAUNCHER_COPY.body}
					</p>
					<div className="mt-6 flex flex-col items-start gap-2">{action}</div>
				</div>
				<StageWindow first={first} />
			</div>
		</section>
	);
}
