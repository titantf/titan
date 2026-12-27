"use client";

import { Button } from "@hype/ui/components/button";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import { PauseIcon, PlayIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { announceJoin } from "@/components/servers/announce-join";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { countLabel, formatDateTime } from "@/lib/format";
import { steamConnectUrl } from "@/lib/steam-connect";

/** Legacy localStorage key: "H\nM\nS". */
const STORAGE_KEY = "titan_randomserverjoin";

function readStored(): [number, number, number] {
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (raw) {
			const [h, m, s] = raw.split("\n").map(Number);
			if ([h, m, s].every((n) => Number.isFinite(n) && (n ?? 0) >= 0)) {
				return [h ?? 0, m ?? 30, s ?? 0];
			}
		}
	} catch {
		// storage unavailable
	}
	return [0, 30, 0];
}

/**
 * Hop servers on a timer (legacy randomserver.php): steam://connect to a
 * random server every H:M:S. Inside the Play page's Random server card.
 */
export function RandomJoin() {
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () =>
			api.get<{ items: { address: string; countryId: string }[] }>(
				"/api/servers/random"
			),
		queryKey: ["servers", "random"],
	});
	const [time, setTime] = useState<[number, number, number]>([0, 30, 0]);
	const [running, setRunning] = useState(false);
	const [log, setLog] = useState<{ id: number; text: string }[]>([]);
	const servers = useRef<string[]>([]);
	servers.current = data?.items.map((i) => i.address) ?? [];

	useEffect(() => {
		setTime(readStored());
	}, []);

	useEffect(() => {
		try {
			window.localStorage.setItem(STORAGE_KEY, time.join("\n"));
		} catch {
			// ignore
		}
	}, [time]);

	const intervalMs = time[0] * 3_600_000 + time[1] * 60_000 + time[2] * 1000;

	useEffect(() => {
		if (!running || intervalMs < 1000) {
			return;
		}
		const join = () => {
			const list = servers.current;
			if (list.length === 0) {
				return;
			}
			const address = list[Math.floor(Math.random() * list.length)];
			if (!address) {
				return;
			}
			if (!announceJoin()) {
				setRunning(false);
				return;
			}
			setLog((prev) => [
				{
					id: (prev[0]?.id ?? 0) + 1,
					text: `${formatDateTime(Date.now())}: joined ${address}`,
				},
				...prev,
			]);
			window.location.href = steamConnectUrl(address);
		};
		join();
		const id = window.setInterval(join, intervalMs);
		return () => window.clearInterval(id);
	}, [running, intervalMs]);

	const field = (index: 0 | 1 | 2, label: string) => (
		<Field>
			<FieldLabel htmlFor={`rs-${label}`}>{label}</FieldLabel>
			<Input
				disabled={running}
				id={`rs-${label}`}
				min={0}
				onChange={(e) => {
					const value = Math.max(0, Math.floor(Number(e.target.value) || 0));
					setTime((prev) => {
						const next = [...prev] as [number, number, number];
						next[index] = value;
						return next;
					});
				}}
				type="number"
				value={time[index]}
			/>
		</Field>
	);

	return (
		<div className="space-y-3">
			<div className="grid grid-cols-3 gap-2">
				{field(0, "Hours")}
				{field(1, "Minutes")}
				{field(2, "Seconds")}
			</div>
			<Button
				className="w-full"
				disabled={intervalMs < 1000 || servers.current.length === 0}
				onClick={() => setRunning((r) => !r)}
				variant={running ? "secondary" : "outline"}
			>
				{running ? <PauseIcon /> : <PlayIcon />}
				{running ? "Stop hopping" : "Start hopping"}
			</Button>
			{error ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title="Couldn't load the server pool"
				/>
			) : (
				<p className="text-muted-foreground text-xs">
					{isPending
						? "Loading servers…"
						: `${countLabel(servers.current.length, "server")} in the pool. Keep this tab open while it runs.`}
				</p>
			)}
			{log.length > 0 ? (
				<ol className="max-h-40 space-y-1 overflow-auto rounded-lg bg-muted/50 p-3 text-xs tabular-nums">
					{log.map((line) => (
						<li key={line.id}>{line.text}</li>
					))}
				</ol>
			) : null}
		</div>
	);
}
