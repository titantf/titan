// Everything the HUDs page does with the HUDs this PC has, and the window that
// waits for TF2 to close.
import { useState } from "react";
import { toast } from "sonner";

import { formatBytes, formatNumberFull } from "../lib/format";
import {
	afterHud,
	goesIn,
	type Hud,
	type HudDesign,
	type HudPlan,
	makesRoom,
} from "../lib/huds";
import { dropContentProgress, keys, useCommand } from "../lib/queries";
import { call, pickZip } from "../lib/tauri";
import { HudWindow } from "./hud-window";

export function useHudActions(
	huds: readonly Hud[],
	nameOf: (hud: Hud) => string,
	/** Opens a HUD made here in the builder. */
	onEdit: (design: HudDesign) => void
) {
	const [plan, setPlan] = useState<HudPlan | null>(null);
	const [open, setOpen] = useState(false);
	const invalidate = [keys.custom, keys.content];
	const use = useCommand("use_hud", invalidate);
	const park = useCommand("park_hud", invalidate);
	const remove = useCommand("delete_custom_entry", invalidate);
	const uninstall = useCommand("uninstall_content_pack", invalidate);
	const read = useCommand("read_built_hud");
	const save = useCommand("save_hud_file");
	const show = useCommand("open_custom_folder");

	/** The other HUDs that are on, as TF2 looks through them. */
	const othersOn = (hud: Hud) =>
		huds.filter((h) => h.enabled && h !== hud).map(nameOf);

	/** Goes ahead when Steam says TF2 is closed; else the window asks. */
	const whenClosed = async (next: HudPlan) => {
		const running = await call("tf2_running").catch(() => null);
		if (running === false) {
			next.run();
			return;
		}
		setPlan(next);
		setOpen(true);
	};

	return {
		busy:
			use.isPending ||
			park.isPending ||
			remove.isPending ||
			uninstall.isPending,
		delete: (hud: Hud) => {
			const name = nameOf(hud);
			const done = { onSuccess: () => toast.success(`Deleted ${name}.`) };
			setPlan({
				about: hud.enabled
					? afterHud(othersOn(hud))
					: "TF2 doesn't use it now, so nothing changes in the game.",
				action: "Delete",
				checks: [
					{
						text:
							hud.pack || hud.source
								? "You can install it again from Downloads. Changes you made to its files are gone."
								: "It can't be brought back. Save it as a file first to keep a copy.",
						title: `Deletes ${formatNumberFull(hud.fileCount)} files, ${formatBytes(hud.size)}`,
						tone: "stop",
					},
				],
				danger: true,
				parked: !hud.enabled,
				run: () =>
					hud.pack
						? uninstall.mutate(
								{ key: hud.pack },
								{
									onSuccess: (_done, { key }) => {
										dropContentProgress(key);
										done.onSuccess();
									},
								}
							)
						: remove.mutate({ enabled: hud.enabled, name: hud.name }, done),
				title: `Delete ${name}`,
			});
			setOpen(true);
		},
		dialog: plan ? (
			<HudWindow onOpenChange={setOpen} open={open} plan={plan} />
		) : null,
		edit: ({ enabled, name }: Hud) =>
			read.mutate({ enabled, name }, { onSuccess: onEdit }),
		park: (hud: Hud) => {
			const name = nameOf(hud);
			return whenClosed({
				about: afterHud(othersOn(hud)),
				action: "Turn off",
				checks: [
					{
						text: "It gets parked, not deleted. Switch back any time in HUDs.",
						title: "Moves out of TF2's custom folder",
						tone: "swap",
					},
				],
				run: () =>
					park.mutate(
						{ name: hud.name },
						{ onSuccess: () => toast.success(`${name} is parked.`) }
					),
				title: `Turn off ${name}`,
			});
		},
		save: async (hud: Hud) => {
			const dest = await pickZip(true, `${nameOf(hud)}.zip`);
			if (dest) {
				save.mutate(
					{ dest, enabled: hud.enabled, name: hud.name },
					{ onSuccess: () => toast.success(`Saved ${nameOf(hud)} as a file.`) }
				);
			}
		},
		saving: save.isPending,
		show: ({ enabled, name }: Hud) => show.mutate({ enabled, name }),
		use: (hud: Hud) => {
			const name = nameOf(hud);
			const others = othersOn(hud);
			return whenClosed({
				about: "TF2 loads it the next time the game starts.",
				action: "Use this",
				checks: [goesIn(hud.name), ...makesRoom(others)],
				run: () =>
					use.mutate(
						{ enabled: hud.enabled, name: hud.name },
						{
							onSuccess: () =>
								toast.success(
									others.length > 0
										? `${name} is in use. Parked: ${others.join(", ")}.`
										: `${name} is in use.`
								),
						}
					),
				title: `Use ${name}`,
			});
		},
	};
}

export type HudActions = ReturnType<typeof useHudActions>;
