"use client";

// The player between their slots (#7054), in 3D (#1642): drag to turn. Drawn by
// the site's one stage (@hype/tf-stage), which loads once the card is near
// the screen, rests off it and holds still for reduced motion. Until the
// class is in, and for good on a weak phone or without 3D, its still stands
// there. Low performance mode keeps it too, with a button for the 3D one.
// An Exotic turns the player into its robot (#1847): the stage then shows that
// robot at its real size, a label says so and a line marks the normal height.

import type { WeaponClass } from "@hype/contracts/weapon-loadout";
import type { MercFigure, MercRobot, MercSpec } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useStageControl } from "@/components/items/inspect/stage-control";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import type { StageSides } from "@/components/tf2/loadout-stage";
import {
	BACKDROP,
	MercMiddle,
	SlotsBeside,
} from "@/components/tf2/merc-poster";
import { MercStageView } from "@/components/tf2/merc-stage-late";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import { NormalSize } from "@/components/tf2/normal-size";
import { useCatalog } from "@/components/tf2/use-catalog";
import { useReached } from "@/components/worn-look/use-reached";
import { useStill3d } from "@/hooks/use-lite";

import { keepsStill } from "./keeps-still";
import { type MercWeapons, weaponMercSpec } from "./weapon-merc-spec";

/** "Giant Soldier" where the weapon has the name (#2929), else "Giant robot Soldier". */
const robotName = (
	{ giant }: MercRobot,
	cls: WeaponClass,
	name: string | undefined
) => name ?? `${giant ? "Giant robot" : "Robot"} ${cls.name}`;

const LABEL =
	"absolute rounded-md bg-background/85 px-1.5 py-0.5 text-foreground text-xs";

/** What the picture shows, for screen readers; a robot wears no Backbling. */
function mercLabel(
	cls: WeaponClass,
	robot: MercRobot | null | undefined,
	name: string | undefined,
	holding: string,
	backName: string | undefined
): string {
	if (robot) {
		return `${robotName(robot, cls, name)} holding ${holding}`;
	}
	const wears = backName ? `, ${backName} on the back` : "";
	return `${cls.name} holding ${holding}${wears}`;
}

/** Which robot the stage shows, and how big. */
function RobotLabel({
	beside,
	cls,
	name,
	robot,
}: {
	/** The slots stand on both sides: it goes between them. */
	beside: boolean;
	cls: WeaponClass;
	name: string | undefined;
	robot: MercRobot;
}) {
	const size = Math.round(robot.scale * 100) / 100;
	return (
		<p
			className={cn(
				LABEL,
				"pointer-events-none bottom-2 font-medium",
				beside ? "inset-x-[26%] mx-auto w-fit" : "left-2"
			)}
		>
			{robotName(robot, cls, name)}
			{size === 1 ? null : `, ${size}× size`}
		</p>
	);
}

function ClassStill({
	cls,
	team,
}: {
	cls: WeaponClass;
	team: NonNullable<MercWeapons["team"]>;
}) {
	return (
		// biome-ignore lint/performance/noImgElement: a fixed cut-out from public/, already sized
		<img
			alt=""
			className="size-full object-contain p-3"
			decoding="async"
			fetchPriority="high"
			height={400}
			src={`/art/classes/${cls.id}-${team}.webp`}
			width={320}
		/>
	);
}

export function WeaponMerc({
	back,
	backName,
	body,
	className,
	cls,
	holding,
	items,
	kept,
	kit,
	slot,
	slots,
	still,
	team = "red",
}: Omit<MercWeapons, "cls" | "items"> & {
	/** The name of what is on their back, for screen readers. */
	backName?: string;
	className?: string;
	cls: WeaponClass;
	/** The name of the weapon in their hands, for screen readers. */
	holding: string;
	/** What the class has equipped in TF2; undefined while it is asked for. */
	items: MercWeapons["items"] | undefined;
	/** What stands on both sides of them; they have the whole box without. */
	slots?: StageSides;
	/** What stands there until the 3D is drawn; the class when left out. */
	still?: ReactNode;
}) {
	const box = useRef<HTMLDivElement>(null);
	const reached = useReached(box);
	// In the item viewer the 3D was asked for already.
	const control = useStageControl();
	const { hold, offer, show } = useStill3d(control !== null);
	const [asked, setAsked] = useState(control !== null);
	const wanted = !hold && (asked || !keepsStill());
	const { catalog, state: read } = useCatalog(cls.id, reached && wanted);
	useEffect(() => {
		if (read === "failed") {
			control?.report("failed");
		}
	}, [control, read]);
	const key =
		catalog && items
			? JSON.stringify(
					weaponMercSpec(catalog, {
						back,
						body,
						cls: cls.id,
						items,
						kept,
						kit,
						slot,
						team,
					})
				)
			: "";
	// The player before stays on the stage until the next one is known, so
	// the stage is not built again for every class.
	const [spec, setSpec] = useState<MercSpec | null>(null);
	useEffect(() => {
		if (key) {
			setSpec(JSON.parse(key) as MercSpec);
		}
	}, [key]);
	/** The class the stage shows now. */
	const [shown, setShown] = useState<string | null>(null);
	const [figure, setFigure] = useState<MercFigure | null>(null);
	const onState = (state: MercStageState) => {
		if (state !== "loading") {
			setShown(state === "ready" && spec ? spec.cls : null);
		}
	};
	const ready = shown === cls.id;
	const robot = ready ? figure?.robot : null;
	const normalTop = robot ? (figure?.normalTop ?? null) : null;
	return (
		<div
			className={cn(
				"relative isolate overflow-hidden rounded-xl bg-brand",
				className
			)}
			data-figure={robot ? "robot" : "class"}
			data-merc={ready ? "ready" : "still"}
			ref={box}
			style={BACKDROP}
		>
			<MercMiddle slots={slots}>
				{ready ? null : (
					<div className="absolute inset-0">
						{still ?? <ClassStill cls={cls} team={team} />}
					</div>
				)}
				{offer ? (
					<ShowIn3dButton
						onClick={() => {
							setAsked(true);
							show();
						}}
					/>
				) : null}
				{normalTop === null ? null : (
					<NormalSize
						className="border-brand-foreground/70"
						labelClassName={slots && "left-[18%]"}
						top={normalTop}
					/>
				)}
				{spec && wanted ? (
					<MercStageView
						className={cn(
							"absolute inset-0 size-full cursor-grab touch-pan-y active:cursor-grabbing",
							ready || "opacity-0"
						)}
						label={mercLabel(cls, robot, body?.name, holding, back && backName)}
						onFigure={setFigure}
						onState={onState}
						spec={spec}
					/>
				) : null}
			</MercMiddle>
			{robot ? (
				<RobotLabel
					beside={slots !== undefined}
					cls={cls}
					name={body?.name}
					robot={robot}
				/>
			) : null}
			<SlotsBeside slots={slots} />
		</div>
	);
}
