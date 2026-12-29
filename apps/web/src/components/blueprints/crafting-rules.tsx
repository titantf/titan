import {
	ArrowLeftRightIcon,
	BanIcon,
	ClockIcon,
	CoinsIcon,
	HandIcon,
	HeartCrackIcon,
	ScrollTextIcon,
	ShirtIcon,
	StarIcon,
	TagIcon,
} from "lucide-react";

import {
	type ExplainerFact,
	ExplainerFacts,
	ExplainerFigure,
	type ExplainerStep,
	ExplainerSteps,
} from "@/components/core/explainer";

import { CraftingPress, PRESS_CAPTION } from "./crafting-press";
import { CraftScene, FillScene, ListScene, SignedScene } from "./explainer-art";
import { Panel } from "./panel";

const STEPS: ExplainerStep[] = [
	{
		art: <FillScene />,
		text: "Pick items yourself, or Fill for me takes the lowest quality first, then the most worn.",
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

const FREE: ExplainerFact = {
	icon: CoinsIcon,
	text: "Blueprints are free: no credits, no gems",
};
const PAID: ExplainerFact = {
	icon: CoinsIcon,
	text: "A trade-up costs credits when your items are worth less than the result",
};
const USED_UP: ExplainerFact = {
	icon: ScrollTextIcon,
	text: "Each craft uses up one blueprint",
};
const DAILY: ExplainerFact = {
	icon: ClockIcon,
	text: "A few have a daily limit, reset 00:00 UTC",
};
const BY_HAND: ExplainerFact[] = [
	{ icon: HandIcon, text: "Mythic and Exotic weapons" },
	{ icon: HandIcon, text: "Weapons of Legends" },
	{ icon: HandIcon, text: "Weapons you named or described" },
];

const NEVER_USED: ExplainerFact[] = [
	{ icon: ShirtIcon, text: "Worn in a loadout" },
	{ icon: StarIcon, text: "Favourites" },
	{ icon: TagIcon, text: "Listed on the market" },
	{ icon: ArrowLeftRightIcon, text: "In an open trade" },
	{ icon: BanIcon, text: "Not usable in crafting" },
];
const BROKEN: ExplainerFact = { icon: HeartCrackIcon, text: "Broken weapons" };

/**
 * How crafting works, as a picture: the press, then the steps a player
 * goes through before and after Craft, then the small print. Shown next to
 * the list and the workbench.
 */
export function CraftingRules({
	daily,
	free = true,
	paid,
	usesUp,
	weapons,
}: {
	/** One of the blueprints has a daily limit. */
	daily: boolean;
	/** One of the recipes costs nothing. */
	free?: boolean;
	/** One of the recipes is a trade-up (#342). */
	paid: boolean;
	/** One of the recipes takes its blueprint, an item (#1895). */
	usesUp: boolean;
	/** One of the blueprints takes custom weapons. */
	weapons: boolean;
}) {
	return (
		<Panel id="bp-rules" title="How crafting works">
			<div className="space-y-4 px-4 py-4">
				<ExplainerFigure caption={PRESS_CAPTION}>
					<CraftingPress />
				</ExplainerFigure>
				<ExplainerSteps steps={STEPS} />
				<ExplainerFacts
					facts={[
						...(usesUp ? [USED_UP] : []),
						...(free ? [FREE] : []),
						...(paid ? [PAID] : []),
						...(daily ? [DAILY] : []),
					]}
				/>
				{weapons ? (
					<ExplainerFacts facts={BY_HAND} label="Only when you pick them" />
				) : null}
				<ExplainerFacts
					facts={weapons ? [...NEVER_USED, BROKEN] : NEVER_USED}
					label="Never put in a craft"
				/>
			</div>
		</Panel>
	);
}
