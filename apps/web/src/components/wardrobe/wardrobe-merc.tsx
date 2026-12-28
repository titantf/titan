"use client";

import type { MercSpec } from "@hype/tf-stage";
import { type ReactNode, useState } from "react";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { MercStageView } from "@/components/tf2/merc-stage-late";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import { useStill3d } from "@/hooks/use-lite";

/** The merc of a Wardrobe item; the picture until he is in, and when he
 * cannot be drawn. Low performance mode keeps the picture until asked. */
export function WardrobeMerc({
	label,
	picture,
	spec,
}: {
	label: string;
	picture: ReactNode;
	spec: MercSpec;
}) {
	const { hold, offer, show } = useStill3d();
	const [state, setState] = useState<MercStageState>("loading");
	// Once he stands there, he stays while the next class loads.
	const [stood, setStood] = useState(false);
	return (
		<>
			{hold ? null : (
				<MercStageView
					className="worn-card-canvas"
					label={label}
					onState={(next) => {
						setState(next);
						setStood(
							(before) => next !== "failed" && (before || next === "ready")
						);
					}}
					spec={spec}
				/>
			)}
			{stood && state !== "failed" && !hold ? null : (
				<div className="worn-card-cover">{picture}</div>
			)}
			{offer ? <ShowIn3dButton onClick={show} /> : null}
		</>
	);
}
