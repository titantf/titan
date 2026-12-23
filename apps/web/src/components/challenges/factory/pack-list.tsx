"use client";

import { Badge } from "@hype/ui/components/badge";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { formatUtcDateTime, formatViewerDateTime } from "@/lib/utc";
import type { FactoryOptions } from "../types";
import { errorMessage } from "../utils";

import { packLine } from "./pack-line";
import { OPTIONS_KEY } from "./shared";

function PackDetails({ pack }: { pack: FactoryOptions["sets"][number] }) {
	const dateTime = useHydrated() ? formatViewerDateTime : formatUtcDateTime;
	const line = packLine(pack, dateTime);
	return line ? <p className="text-muted-foreground text-xs">{line}</p> : null;
}

export function PackList({ options }: { options: FactoryOptions }) {
	const queryClient = useQueryClient();
	const toggle = useMutation({
		mutationFn: ({ id, enabled }: { enabled: boolean; id: string }) =>
			api.patch(`/api/challenges/factory/sets/${id}`, { enabled }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: OPTIONS_KEY }),
	});
	if (options.sets.length === 0) {
		return <p className="text-muted-foreground text-sm">No campaigns yet.</p>;
	}
	return (
		<ul className="divide-y rounded-lg bg-tint">
			{options.sets.map((s) => (
				<li className="flex items-center gap-3 px-3 py-2" key={s.id}>
					<div className="min-w-0 flex-1">
						<p className="truncate font-medium text-sm">
							{s.name}{" "}
							<span className="text-muted-foreground text-xs">
								{s.categoryName}
							</span>
						</p>
						<PackDetails pack={s} />
					</div>
					{s.code ? (
						<Badge className="font-mono" variant="outline">
							{s.code}
						</Badge>
					) : null}
					{options.isRoot ? (
						<Switch
							aria-label={`Enable ${s.name}`}
							checked={s.enabled}
							disabled={toggle.isPending}
							onCheckedChange={(enabled) =>
								toggle.mutate({ enabled, id: s.id })
							}
						/>
					) : (
						<Badge variant={s.enabled ? "default" : "secondary"}>
							{s.enabled ? "Live" : "Disabled"}
						</Badge>
					)}
				</li>
			))}
		</ul>
	);
}
