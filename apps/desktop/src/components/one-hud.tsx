// TF2 uses one HUD, and one upgrade station, at a time. Before one is
// installed or turned on, the window says which other one goes off for it.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { goesIn, type HudPlan, makesRoom } from "../lib/huds";
import { isHud, isOneAtATime } from "../lib/mods";
import { keys } from "../lib/queries";
import { call, errorMessage } from "../lib/tauri";
import type { PackView } from "../lib/types";
import { HudWindow } from "./hud-window";

const OFF_NOTE = "It gets turned off, not deleted. Turn it back on any time.";

/** `named` puts the entries' names in words. */
export function useOneHud(
	{ key, local, name }: PackView,
	named: (entries: string[]) => string
) {
	const client = useQueryClient();
	const [plan, setPlan] = useState<HudPlan | null>(null);
	const [open, setOpen] = useState(false);

	const turnOn = useMutation({
		mutationFn: async () => {
			const entry = `titan-${key}`;
			if (isOneAtATime(key)) {
				// All of it or nothing, also when the launcher stops halfway.
				return call("use_hud", { enabled: false, name: entry });
			}
			await call("set_custom_entry_enabled", { enabled: true, name: entry });
			return [];
		},
		onError: (error) => toast.error(errorMessage(error)),
		onSettled: () =>
			Promise.all(
				[keys.content, keys.custom].map((queryKey) =>
					client.invalidateQueries({ queryKey })
				)
			),
		onSuccess: (others) =>
			toast.success(
				others.length > 0
					? `${name} is on. Turned off: ${named(others)}.`
					: `${name} is on.`
			),
	});

	const ask = async (
		verb: "Install" | "Turn on",
		run: (others: string[]) => void
	) => {
		// One that is installed is updated where it is.
		if (!isOneAtATime(key) || (verb === "Install" && local)) {
			run([]);
			return;
		}
		// The install itself checks again, and says what went wrong.
		const [others, running] = await Promise.all([
			call("list_mod_conflicts", { key }).catch(() => []),
			call("tf2_running").catch(() => null),
		]);
		if (others.length === 0 && running === false) {
			run([]);
			return;
		}
		setPlan({
			about:
				verb === "Install"
					? "One click. No zip to unpack."
					: "TF2 loads it the next time the game starts.",
			action: others.length > 0 ? `${verb} and use` : verb,
			checks: [
				goesIn(`titan-${key}`),
				...makesRoom(
					others.map((other) => named([other])),
					isHud(key) ? undefined : OFF_NOTE
				),
			],
			run: () => run(others),
			title: `${verb} ${name}`,
		});
		setOpen(true);
	};

	return {
		ask,
		dialog: plan ? (
			<HudWindow onOpenChange={setOpen} open={open} plan={plan} />
		) : null,
		turnOn: () => ask("Turn on", () => turnOn.mutate()),
		turningOn: turnOn.isPending,
	};
}
