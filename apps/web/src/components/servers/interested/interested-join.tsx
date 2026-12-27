"use client";

import {
	type InterestedTarget,
	interestedKey,
} from "@hype/contracts/interested-limits";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { LogInIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { announceJoin } from "@/components/servers/announce-join";
import { useInterestedJoin } from "@/components/servers/interested/use-interested";
import { useStartWanted } from "@/components/servers/interested/use-start-wanted";
import { useInGame } from "@/hooks/use-in-game";

const WAIT_LINES = {
	full: "Every server is full. Join comes back here when a place is free.",
	starting: "A server is getting ready. Join shows here in a minute.",
} as const;

interface JoinProps {
	className?: string;
	/** Called when the player goes there. */
	onJoin?: () => void;
	target: InterestedTarget;
}

function Line({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<p className={cn("text-sm", className)} role="status">
			{children}
		</p>
	);
}

/**
 * No server has it on yet: the press gets one. Asked once more first: when
 * another player pressed a moment ago, everybody waits for the same server.
 */
function StartButton({
	className,
	onJoin,
	target,
}: Omit<JoinProps, "target"> & { target: string }) {
	const join = useInterestedJoin(target);
	const start = useStartWanted(target, async () => {
		await join.refetch();
		onJoin?.();
	});
	const [checking, setChecking] = useState(false);
	const press = async () => {
		setChecking(true);
		const { data } = await join.refetch();
		setChecking(false);
		if (data?.state === "start" && data.play) {
			start.press({ play: data.play, title: data.title });
		}
	};
	return (
		<Button
			busy={checking || start.busy}
			className={className}
			onClick={press}
			title="Get a server with it and join the others"
		>
			<LogInIcon aria-hidden="true" />
			Join
		</Button>
	);
}

/**
 * The Join button of an "Enough players" notice (#1922): the server where they
 * meet, or one that changes to it. Shows nothing when there is nothing to
 * join, or when the player is on it.
 */
export function InterestedJoin({ className, onJoin, target }: JoinProps) {
	const inGame = useInGame();
	const key = interestedKey(target);
	const { data } = useInterestedJoin(key);
	if (!data || data.state === "none") {
		return null;
	}
	if (data.state === "starting" || data.state === "full") {
		return <Line className={className}>{WAIT_LINES[data.state]}</Line>;
	}
	if (data.state === "start") {
		return data.play ? (
			<StartButton className={className} onJoin={onJoin} target={key} />
		) : null;
	}
	// The game's own browser cannot open a connect link.
	if (inGame) {
		return (
			<Line className={className}>
				Type !servers in chat to go to {data.server}.
			</Line>
		);
	}
	return (
		<Button
			className={className}
			nativeButton={false}
			onClick={(event) => {
				if (announceJoin(event)) {
					onJoin?.();
				}
			}}
			render={<a aria-label={`Join ${data.server}`} href={data.connectUrl} />}
		>
			<LogInIcon aria-hidden="true" />
			Join
		</Button>
	);
}
