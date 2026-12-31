"use client";

// The builder's steps as tabs, for a window with a fixed height. A press on
// something on the board shows its fields: that is what the press was for.

import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { type ReactNode, useEffect, useState } from "react";

import type { Target } from "@/lib/tf2/hud/layout";

import { BUILDER_STEPS } from "./steps";

export function TabbedSteps({
	elements,
	finish,
	last,
	look,
	picked,
	start,
}: {
	elements: ReactNode;
	/** The page's last step; it stays, so what it is doing goes on. */
	finish: (shown: boolean) => ReactNode;
	last: string;
	look: ReactNode;
	picked: Target | undefined;
	start: ReactNode;
}) {
	const [step, setStep] = useState<string>("Start");
	useEffect(() => {
		if (picked) {
			setStep("Elements");
		}
	}, [picked]);
	const bodies = { Elements: elements, Look: look, Start: start };
	return (
		<Tabs
			className="min-w-0 gap-0"
			onValueChange={(value) => setStep(String(value))}
			value={step}
		>
			{/* On the page's colour, up to where the page's veil is solid: what
			    scrolls by never shows above or right under the tabs. */}
			<div className="sticky top-(--hud-top,0px) z-10 -mx-1 bg-background px-1 pb-3 before:absolute before:inset-x-0 before:bottom-full before:h-7 before:bg-background">
				<TabsList aria-label="Steps" className="w-full">
					{[...BUILDER_STEPS, last].map((name) => (
						<TabsTrigger key={name} value={name}>
							{name}
						</TabsTrigger>
					))}
				</TabsList>
			</div>
			{BUILDER_STEPS.map((name) => (
				<TabsContent className="text-base" key={name} value={name}>
					{bodies[name]}
				</TabsContent>
			))}
			<TabsContent className="text-base" keepMounted value={last}>
				{finish(step === last)}
			</TabsContent>
		</Tabs>
	);
}
