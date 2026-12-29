"use client";

import { TRADE_MESSAGE_MAX } from "@hype/contracts/market-limits";
// "Give yours" on somebody's wishlist (#4987): a spare copy of the viewer goes
// into a trade offer that asks for nothing back.
import type { WishMine } from "@hype/contracts/wishlist";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogFooter,
} from "@hype/ui/components/dialog";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { ArrowLeftRightIcon } from "lucide-react";
import { useId, useState } from "react";

import type { useGiveWish } from "./use-give-wish";
import type { WishOption, WishPlayer } from "./wish-list";
import { WishWindowTop } from "./wish-window";

const copiesLine = (spare: number, name: string) =>
	spare === 1
		? `You have 1 to spare. It goes to ${name} for free.`
		: `You have ${spare} to spare. One of them goes to ${name} for free.`;

export function GiveWishDialog({
	give,
	mine,
	onClose,
	onTrade,
	player,
	wish,
}: {
	give: ReturnType<typeof useGiveWish>;
	mine: WishMine;
	onClose: () => void;
	/** Ask for something back: the full offer window. */
	onTrade: () => void;
	player: WishPlayer;
	wish: WishOption;
}) {
	const [message, setMessage] = useState("");
	const id = useId();
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent>
				<WishWindowTop item={wish.item} player={player} title="Give yours" />
				<p className="text-muted-foreground text-sm">
					{copiesLine(mine.spare, player.name)}
				</p>
				<div className="space-y-1.5">
					<Label htmlFor={id}>Message</Label>
					<Textarea
						id={id}
						maxLength={TRADE_MESSAGE_MAX}
						onChange={(event) => setMessage(event.target.value)}
						placeholder="Optional"
						rows={2}
						value={message}
					/>
				</div>
				<DialogFooter>
					{mine.canTrade ? (
						<Button
							className="max-md:h-11"
							disabled={give.busy}
							onClick={onTrade}
							variant="secondary"
						>
							<ArrowLeftRightIcon />
							Trade it instead
						</Button>
					) : null}
					<Button
						busy={give.busy}
						className="max-md:h-11"
						onClick={() => give.send(wish.item.id, mine.copyId, message)}
					>
						Send offer
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
