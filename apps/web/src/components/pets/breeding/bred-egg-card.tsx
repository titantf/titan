"use client";

import type { OwnPet } from "@hype/contracts/pets/api";
import type { BredEgg } from "@hype/contracts/pets/breeding-api";
import { Button } from "@hype/ui/components/button";
import { EggIcon } from "lucide-react";
import { useState } from "react";

import { useInvalidateInventory } from "@/components/inventory/hooks";
import { TimeLeft } from "@/components/supply/time-left";
import { formatCreditsFull } from "@/lib/format";

import { BredParent } from "./bred-parent";
import { useHatchBredEgg } from "./breeding-api";
import { PairSum } from "./pair-sum";
import { EggPlace } from "./young-place";

/** The egg of two pets (#2890): the sum it came from and the time it needs. */
export function BredEggCard({
	egg,
	now,
	onHatched,
}: {
	egg: BredEgg;
	/** `now` of the answer the egg came with. */
	now: string;
	onHatched: (pet: OwnPet) => void;
}) {
	const [ready, setReady] = useState(
		() => Date.parse(egg.readyAt) <= Date.parse(now)
	);
	const refresh = useInvalidateInventory();
	const hatch = useHatchBredEgg(onHatched);
	return (
		<section className="space-y-5 rounded-3xl bg-card p-3 sm:p-6">
			<PairSum
				first={<BredParent pet={egg.parents[0]} place="first" />}
				partner={<BredParent pet={egg.parents[1]} place="partner" />}
				young={
					<EggPlace>
						<p className="font-semibold text-sm leading-tight">Their egg</p>
						<p className="text-muted-foreground text-xs">
							{ready ? (
								"Ready"
							) : (
								<>
									<TimeLeft
										onDone={() => setReady(true)}
										serverNow={now}
										to={egg.readyAt}
									/>{" "}
									left
								</>
							)}
						</p>
					</EggPlace>
				}
			/>
			<div className="space-y-3 text-center">
				<div className="space-y-1">
					<h2 className="font-semibold text-xl">
						{ready ? "Your egg is ready" : "Your pets have an egg"}
					</h2>
					<p className="text-balance text-muted-foreground text-sm">
						{ready
							? "Hatch it to see who is inside. Then your pets can have another one."
							: "It grows on when you are away, and you get a message when it is ready."}
					</p>
				</div>
				<Button
					busy={hatch.isPending || hatch.isSuccess}
					className="max-sm:w-full"
					disabled={!ready}
					onClick={() => hatch.mutate({ eggId: egg.id }, { onError: refresh })}
				>
					<EggIcon />
					Hatch
				</Button>
				<p className="text-muted-foreground text-xs">
					You paid {formatCreditsFull(egg.price)}
				</p>
			</div>
		</section>
	);
}
