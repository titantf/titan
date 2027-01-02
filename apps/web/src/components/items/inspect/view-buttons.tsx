"use client";

// The buttons that do by keyboard what a drag does on a 3D figure: in the item
// viewer (#2037) and on the page of a species (#7002).
import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { StageControl } from "./stage-control";

/** One press of a turn button, in radians: 16 go all the way round. */
const TURN = Math.PI / 8;

export function ViewButton({
	children,
	disabled,
	label,
	onClick,
}: {
	children: ReactNode;
	disabled: boolean;
	label: string;
	onClick: () => void;
}) {
	return (
		<Button
			aria-label={label}
			className="max-md:size-11"
			disabled={disabled}
			onClick={onClick}
			size="icon"
			title={label}
			variant="secondary"
		>
			{children}
		</Button>
	);
}

export function TurnButtons({
	control,
	ready,
}: {
	control: Pick<StageControl, "turnBy">;
	ready: boolean;
}) {
	return (
		<>
			<ViewButton
				disabled={!ready}
				label="Turn left"
				onClick={() => control.turnBy(-TURN)}
			>
				<ArrowLeftIcon />
			</ViewButton>
			<ViewButton
				disabled={!ready}
				label="Turn right"
				onClick={() => control.turnBy(TURN)}
			>
				<ArrowRightIcon />
			</ViewButton>
		</>
	);
}
