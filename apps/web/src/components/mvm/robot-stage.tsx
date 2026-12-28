"use client";

// The robot of the preview in 3D (#1961): TF2's own robot model on the site's
// one stage (@hype/tf-stage), BLU, at its size, with its weapon and its
// cosmetics on. The stage loads once the preview is on the screen. Its picture
// stands there until then, and stays on a phone, on a weak device, in low
// performance mode and for a robot without a model; a button loads the 3D one
// where only the device held it back.

import type { TfClass } from "@hype/contracts/tf2-creations/common";
import type { MercFigure, MercSpec } from "@hype/tf-stage";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { keepsStill } from "@/components/inventory/keeps-still";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { MercStageView } from "@/components/tf2/merc-stage-late";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import { NormalSize } from "@/components/tf2/normal-size";
import { useCatalog } from "@/components/tf2/use-catalog";
import { useReached } from "@/components/worn-look/use-reached";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useStill3d } from "@/hooks/use-lite";
import { isHuman } from "@/lib/mvm/cosmetics";
import { modelClass, robotMerc, robotNotes } from "@/lib/mvm/robot-merc";
import type { RobotPreview } from "@/lib/mvm/robot-preview";

import { Hint } from "./fields";
import { TOUCH_ICON } from "./touch";

/** A slider moves through many sizes; the stage gets the one it rests on. */
const SETTLE_MS = 200;

const fillOf = ({ face }: RobotPreview) =>
	face.giant ? "bg-destructive/20" : "bg-tint-strong";

/** Whether the 3D robot loads, and whether a button offers it. */
function useWanted3d() {
	const { hold, offer, show } = useStill3d();
	const phone = useIsMobile();
	const [asked, setAsked] = useState(false);
	// `hold` is on in the server render, which has no device to ask about.
	const light = !(hold || asked) && (phone || keepsStill());
	return {
		ask: () => {
			setAsked(true);
			show();
		},
		offered: offer || light,
		wanted: !(hold || light),
	};
}

/** What the stage draws; the robot before stays until the next is known. */
function useMerc(cls: TfClass, preview: RobotPreview, active: boolean) {
	const { catalog } = useCatalog(cls, active);
	const key = useDebouncedValue(
		catalog ? JSON.stringify(robotMerc(catalog, cls, preview)) : "",
		SETTLE_MS
	);
	const [spec, setSpec] = useState<MercSpec | null>(null);
	useEffect(() => {
		if (key) {
			setSpec(JSON.parse(key) as MercSpec);
		}
	}, [key]);
	return spec;
}

interface RobotStageProps {
	/** Its size and shape. */
	className: string;
	/** What stands there without the 3D robot. */
	picture: ReactNode;
	preview: RobotPreview;
}

function ModelStage({
	className,
	cls,
	picture,
	preview,
}: RobotStageProps & { cls: TfClass }) {
	const box = useRef<HTMLDivElement>(null);
	const reached = useReached(box);
	const { ask, offered, wanted } = useWanted3d();
	const spec = useMerc(cls, preview, reached && wanted);
	/** The class the stage shows now. */
	const [shown, setShown] = useState<string | null>(null);
	const [figure, setFigure] = useState<MercFigure | null>(null);
	const onState = (state: MercStageState) => {
		if (state !== "loading") {
			setShown(state === "ready" && spec ? spec.cls : null);
		}
	};
	// Without its robot model the stage has the class itself: the picture is
	// the better robot then.
	const isRobot = Boolean(figure?.robot) || isHuman(preview.full.extra);
	const ready = wanted && shown === cls && isRobot;
	const still = ready ? null : picture;
	const normalTop = ready ? (figure?.normalTop ?? null) : null;
	return (
		<div
			className={cn("isolate", className, fillOf(preview))}
			data-merc={ready ? "ready" : "still"}
			ref={box}
		>
			{still}
			{offered ? (
				<ShowIn3dButton
					className={cn(
						"top-1.5 right-1.5 bottom-auto left-auto m-0",
						TOUCH_ICON
					)}
					compact
					onClick={ask}
				/>
			) : null}
			{normalTop === null ? null : (
				<NormalSize
					className="border-foreground/40"
					label="Player size"
					labelClassName="pointer-events-none right-2 z-10"
					top={normalTop}
				/>
			)}
			{spec && wanted ? (
				<MercStageView
					className={cn(
						"absolute inset-0 size-full cursor-grab touch-pan-y active:cursor-grabbing",
						ready || "opacity-0"
					)}
					label={preview.kind}
					onFigure={setFigure}
					onState={onState}
					spec={spec}
				/>
			) : null}
		</div>
	);
}

/** The robot at its size: its model where there is one, else its picture. */
export function RobotStage(props: RobotStageProps) {
	const { className, picture, preview } = props;
	const cls = modelClass(preview);
	return cls ? (
		<ModelStage {...props} cls={cls} />
	) : (
		<div aria-hidden className={cn(className, fillOf(preview), "items-center")}>
			{picture}
		</div>
	);
}

/** In words, what the preview cannot show of the robot. */
export function RobotNotes({ preview }: { preview: RobotPreview }) {
	const cls = modelClass(preview);
	const { catalog } = useCatalog(cls ?? "scout", cls !== null);
	return robotNotes(catalog, preview).map((note) => (
		<Hint key={note}>{note}</Hint>
	));
}
