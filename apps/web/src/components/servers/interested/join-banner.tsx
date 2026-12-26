"use client";

import {
	INTERESTED_JOIN_PARAM,
	type InterestedTarget,
	interestedKey,
	parseInterested,
} from "@hype/contracts/interested-limits";
import { Button } from "@hype/ui/components/button";
import { XIcon } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { InterestedJoin } from "./interested-join";
import { kindLine } from "./interested-model";
import { useInterested, useInterestedJoin } from "./use-interested";
import { WantPicture } from "./want-picture";

function Banner({ target }: { target: InterestedTarget }) {
	const key = interestedKey(target);
	const router = useRouter();
	const pathname = usePathname();
	const params = useSearchParams();
	const { data: state } = useInterested(key);
	const { data: join } = useInterestedJoin(key);
	if (!(state?.available && join)) {
		return null;
	}
	const over = join.state === "none";
	const close = () => {
		const rest = new URLSearchParams(params);
		rest.delete(INTERESTED_JOIN_PARAM);
		const query = rest.size > 0 ? `?${rest}` : "";
		router.replace(`${pathname}${query}` as Route, { scroll: false });
	};
	return (
		<section
			aria-label={`Join ${state.title}`}
			className="flex flex-wrap items-center gap-3 rounded-[20px] bg-card p-3 sm:flex-nowrap"
		>
			<WantPicture
				className="h-14 w-18 shrink-0 rounded-xl"
				height={56}
				kind={state.kind}
				map={state.map}
				width={72}
			/>
			<div className="min-w-0 flex-1">
				<p className="font-semibold">
					{over
						? `Nothing to join for ${state.title}`
						: `Enough players for ${state.title}`}
				</p>
				<p className="text-[13px] text-muted-foreground">
					{over
						? "You are on the server already, or the others have left."
						: kindLine(state)}
				</p>
			</div>
			<InterestedJoin
				className="h-9 max-sm:order-last max-sm:w-full"
				target={target}
			/>
			<Button
				aria-label="Close"
				onClick={close}
				size="icon-lg"
				title="Close"
				variant="ghost"
			>
				<XIcon aria-hidden="true" />
			</Button>
		</section>
	);
}

/**
 * On top of the Play page from an "Enough players" notice (#1922, #2202): Join
 * for what it is about, whichever kind.
 */
export function JoinBanner() {
	const target = parseInterested(
		useSearchParams().get(INTERESTED_JOIN_PARAM) ?? ""
	);
	return target ? <Banner target={target} /> : null;
}
