import type { PokerSeat, PokerView } from "@hype/contracts/poker";
import { Button } from "@hype/ui/components/button";
import { useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { playSfx } from "@/lib/sfx";
import { unansweredOf } from "../tables/repeat-bet";
import { BuyInPanel } from "./buy-in-panel";
import { canTopUp, isLive } from "./table-state";
import { useLeaveTable, useSitOut, useTopUp } from "./use-poker";
import { waitWords } from "./words";

const SMALL = "h-10 min-w-0 flex-1 px-2";

function LeaveButton({
	onLeave,
	seat,
	view,
}: {
	/** The viewer asked to leave: losing the chair is no surprise then. */
	onLeave: () => void;
	seat: PokerSeat;
	view: PokerView;
}) {
	const leave = useLeaveTable();
	const send = () => {
		onLeave();
		leave.mutate({ table: view.table });
	};
	if (!(view.round.playing && isLive(seat))) {
		return (
			<Button
				busy={leave.isPending}
				className={SMALL}
				disabled={leave.isPending}
				onClick={send}
				size="lg"
				variant="ghost"
			>
				Leave
			</Button>
		);
	}
	return (
		<ConfirmButton
			busy={leave.isPending}
			className={SMALL}
			confirmLabel="Leave the table"
			description={
				seat.stack === 0
					? "You are all in, so your cards stay in the hand. Your chair is free after it, and what you win goes to your wallet."
					: "Your cards are folded and what you bet in this hand stays in the pot. The rest goes back to your wallet."
			}
			disabled={leave.isPending}
			onConfirm={send}
			size="default"
			title="Leave during the hand?"
			variant="ghost"
		>
			Leave
		</ConfirmButton>
	);
}

/** For a player who has nothing to decide: the break, more coins, leaving. */
export function SeatButtons({
	balance,
	onLeave,
	seat,
	view,
}: {
	/** Null while it is not known. */
	balance: number | null;
	onLeave: () => void;
	/** The viewer's chair. */
	seat: PokerSeat;
	view: PokerView;
}) {
	const { table } = view;
	const [adds, setAdds] = useState(false);
	const sitOut = useSitOut();
	const topUp = useTopUp(() => {
		setAdds(false);
		playSfx("coin");
	});
	const can = canTopUp(seat, view);
	if (adds && can) {
		return (
			<BuyInPanel
				balance={balance}
				busy={topUp.isPending}
				error={topUp.error}
				held={unansweredOf(topUp)?.coins}
				onCancel={() => {
					topUp.reset();
					setAdds(false);
				}}
				onSend={(coins) => topUp.mutate({ coins, table })}
				sendLabel="Add"
				stack={seat.stack}
				table={table}
				title="Add coins to your stack"
			/>
		);
	}
	return (
		<>
			<p className="px-1.5 text-muted-foreground text-sm" role="status">
				{waitWords(view)}
			</p>
			<div className="flex gap-2">
				{seat.stack > 0 ? (
					<Button
						busy={sitOut.isPending}
						className={SMALL}
						disabled={sitOut.isPending}
						onClick={() => sitOut.mutate({ out: !seat.out, table })}
						size="lg"
						variant={seat.out ? "default" : "secondary"}
					>
						{seat.out ? "Deal me in" : "Sit out"}
					</Button>
				) : null}
				{can ? (
					<Button
						className={SMALL}
						onClick={() => {
							topUp.reset();
							setAdds(true);
						}}
						size="lg"
						variant={seat.stack === 0 ? "default" : "secondary"}
					>
						Add coins
					</Button>
				) : null}
				<LeaveButton onLeave={onLeave} seat={seat} view={view} />
			</div>
		</>
	);
}
