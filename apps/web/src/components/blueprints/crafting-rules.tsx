import {
	ArrowLeftRightIcon,
	BanIcon,
	ClockIcon,
	CoinsIcon,
	ShirtIcon,
	StarIcon,
	TagIcon,
} from "lucide-react";
import type { ExplainerFact, ExplainerStep } from "@/components/core/explainer";
import {
	ExplainerFacts,
	ExplainerFigure,
	ExplainerSteps,
} from "@/components/core/explainer";

import { CraftingPress, PRESS_CAPTION } from "./crafting-press";
import { CraftScene, FillScene, ListScene, SignedScene } from "./explainer-art";
import { Panel } from "./panel";

const STEPS: ExplainerStep[] = [
	{
		art: <FillScene />,
		text: "Pick items yourself, or Fill for me takes spare copies and the lowest quality first.",
		title: "Fill the slots",
	},
	{
		art: <ListScene />,
		text: "Before anything happens, you see every item that will be destroyed.",
		title: "Check the list",
	},
	{
		art: <CraftScene />,
		text: "What you put in is destroyed, and a craft can't be undone.",
		title: "Craft",
	},
	{
		art: <SignedScene />,
		text: "The new item says crafted by you, tradable only if every input was.",
		title: "Signed by you",
	},
];

const COSTS: ExplainerFact[] = [
	{ icon: CoinsIcon, text: "Free: no credits, no gems" },
	{ icon: ClockIcon, text: "A few have a daily limit, reset 00:00 UTC" },
];

const NEVER_USED: ExplainerFact[] = [
	{ icon: ShirtIcon, text: "Worn in a loadout" },
	{ icon: StarIcon, text: "Favourites" },
	{ icon: TagIcon, text: "Listed on the market" },
	{ icon: ArrowLeftRightIcon, text: "In a trade offer" },
	{ icon: BanIcon, text: "Not usable in crafting" },
];

/**
 * How crafting works, as a picture: the press, then the steps a player
 * goes through before and after Craft, then the small print. Shown next to
 * the list and the workbench.
 */
export function CraftingRules() {
	return (
		<Panel id="bp-rules" title="How crafting works">
			<div className="space-y-4 px-4 py-4">
				<ExplainerFigure caption={PRESS_CAPTION}>
					<CraftingPress />
				</ExplainerFigure>
				<ExplainerSteps steps={STEPS} />
				<ExplainerFacts facts={COSTS} />
				<ExplainerFacts facts={NEVER_USED} label="Never put in a craft" />
			</div>
		</Panel>
	);
}
