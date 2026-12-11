import { cn } from "@hype/ui/lib/utils";

import { itemImageUrl } from "@/lib/items";

import { Cart } from "./art/cart";
import { Crate } from "./art/crate";
import { LockerDoor } from "./art/locker-door";
import type { GameId } from "./types";

/** The backdrop of each scene: RED, BLU and the tan of a resupply room. */
const BACKDROP: Record<GameId, string> = {
	"locker-match": "#c9ad7c",
	"payload-push": "#5885a2",
	"supply-drop": "#b8383b",
};

const SIGN =
	"flex size-7 items-center justify-center rounded-full bg-[#efe3c6] font-display font-extrabold text-[#35566b] text-sm ring-2 ring-[#35566b]";

function SupplyDropScene() {
	return (
		<div className="flex h-full items-end justify-center gap-[4%] px-[5%] pb-[5%]">
			<span className="w-[28%]">
				<Crate number={1} />
			</span>
			<span className="w-[33%]">
				<Crate haul="big" number={2} />
			</span>
			<span className="w-[28%]">
				<Crate number={3} />
			</span>
		</div>
	);
}

function PayloadPushScene() {
	return (
		<div className="relative h-full">
			<div className="absolute inset-x-[10%] top-[10%] flex justify-between">
				<span className={SIGN}>4</span>
				<span className={SIGN}>7</span>
				<span className={cn(SIGN, "opacity-70")}>?</span>
			</div>
			<span className="absolute inset-x-0 bottom-[20%] h-1.5 bg-[#6b7882]" />
			<span className="absolute bottom-[calc(20%+3px)] left-[34%] w-[32%]">
				<Cart />
			</span>
		</div>
	);
}

function LockerMatchScene() {
	const open =
		"flex aspect-[3/4] w-[21%] items-center justify-center rounded-sm bg-[#e9dfc8] p-[2%]";
	const sandvich = (
		// biome-ignore lint/performance/noImgElement: static legacy item art served from /assets
		<img
			alt=""
			className="w-full object-contain"
			height={64}
			src={itemImageUrl("images/items/sandvich.png")}
			width={64}
		/>
	);
	return (
		<div className="flex h-full items-center justify-center gap-[3%] px-[6%]">
			<span className="aspect-[3/4] w-[21%]">
				<LockerDoor number={1} />
			</span>
			<span className={open}>{sandvich}</span>
			<span className="aspect-[3/4] w-[21%]">
				<LockerDoor number={3} team="blu" />
			</span>
			<span className={open}>{sandvich}</span>
		</div>
	);
}

const SCENES: Record<GameId, () => React.ReactNode> = {
	"locker-match": LockerMatchScene,
	"payload-push": PayloadPushScene,
	"supply-drop": SupplyDropScene,
};

/** A small drawing of a game for its card: decorative, nothing to press. */
export function GameScene({
	game,
	className,
}: {
	game: GameId;
	className?: string;
}) {
	const Scene = SCENES[game];
	return (
		<div
			aria-hidden="true"
			className={cn("overflow-hidden", className)}
			style={{
				backgroundColor: `color-mix(in oklab, ${BACKDROP[game]} 26%, var(--muted))`,
			}}
		>
			<Scene />
		</div>
	);
}
