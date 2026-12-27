// One TF2 setting on the Game settings page: its switch, slider or list,
// saved at once, with Undo while the launcher changes it.
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Slider } from "@hype/ui/components/slider";
import { Switch } from "@hype/ui/components/switch";
import { FileTextIcon, RotateCcwIcon } from "lucide-react";
import { useRef, useState } from "react";

import {
	type GameSetting,
	labelOf,
	sliderAt,
	valueText,
	WORDS,
} from "../lib/game-settings";
import { gameLabelId, markOfGameSetting } from "../lib/setting-dates";
import {
	useSetGameSetting,
	useUndoGameSettings,
} from "../lib/use-game-settings";
import { DlButton } from "./download-item";
import { NewSetting } from "./new-setting";

type Save = (value: string, settled?: () => void) => void;

/** What Undo gives the focus to. */
const CONTROL = "[role=switch], [role=combobox], input[type=range]";

function VolumeOrSize({
	control,
	label,
	onSave,
	percent,
	setting,
	value,
}: {
	control: { max: number; min: number; step: number };
	label: string;
	onSave: Save;
	percent: boolean;
	setting: GameSetting;
	value: string | null;
}) {
	/** Where the thumb is until it was let go and that is saved. */
	const [moving, setMoving] = useState<number | null>(null);
	const one = (next: number | readonly number[]) =>
		typeof next === "number" ? next : (next[0] ?? control.min);
	return (
		<div className="flex w-56 items-center gap-3">
			<Slider
				className="min-w-0 flex-1 py-2"
				format={percent ? { style: "percent" } : undefined}
				max={control.max}
				min={control.min}
				onValueChange={(next) => setMoving(one(next))}
				onValueCommitted={(next) => {
					onSave(String(one(next)), () => setMoving(null));
				}}
				step={control.step}
				thumbLabel={label}
				value={[moving ?? sliderAt(control, value)]}
			/>
			<span className="w-10 text-right font-medium text-sm tabular-nums">
				{valueText(setting, moving === null ? value : String(moving))}
			</span>
		</div>
	);
}

function Control({
	id,
	label,
	onSave,
	setting,
	value,
}: {
	id: string;
	label: string;
	onSave: Save;
	setting: GameSetting;
	value: string | null;
}) {
	const { control } = setting;
	if (control.type === "switch") {
		return (
			<Switch
				aria-labelledby={`${id}-label`}
				checked={value === "on"}
				id={id}
				onCheckedChange={(on) => onSave(on ? "on" : "off")}
			/>
		);
	}
	if (control.type === "slider") {
		return (
			<VolumeOrSize
				control={control}
				label={label}
				onSave={onSave}
				percent={WORDS[setting.id]?.percent ?? false}
				setting={setting}
				value={value}
			/>
		);
	}
	return (
		<OptionSelect
			aria-label={label}
			className="w-56"
			id={id}
			onValueChange={onSave}
			options={control.options.map((option) => ({
				label: valueText(setting, option),
				value: option,
			}))}
			placeholder={valueText(setting, null)}
			value={value ?? ""}
		/>
	);
}

export function GameSettingRow({ setting }: { setting: GameSetting }) {
	const save = useSetGameSetting();
	const undo = useUndoGameSettings();
	const row = useRef<HTMLDivElement>(null);
	const label = labelOf(setting.id);
	const before =
		setting.before === null ? "your own" : valueText(setting, setting.before);
	const id = `game-setting-${setting.id}`;
	return (
		<div
			className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 py-3"
			ref={row}
		>
			<div className="min-w-48 flex-1">
				<div className="flex items-center gap-2">
					<Label
						htmlFor={setting.control.type === "slider" ? undefined : id}
						id={gameLabelId(setting.id)}
					>
						{label}
					</Label>
					<NewSetting id={markOfGameSetting(setting.id)} />
				</div>
				<p className="mt-1">
					{WORDS[setting.id]?.description}
					{setting.playOnly ? " Only counts when PLAY starts TF2." : null}
				</p>
				{setting.inAutoexec ? (
					<p className="mt-1.5 flex items-start gap-1.5">
						<FileTextIcon
							aria-hidden="true"
							className="mt-0.5 size-3.5 shrink-0"
						/>
						<span className="font-medium text-foreground">
							Your autoexec.cfg sets this too. What you pick here wins.
						</span>
					</p>
				) : null}
			</div>
			<div className="flex shrink-0 flex-wrap items-center gap-2">
				{setting.changed ? (
					<DlButton
						busy={undo.isPending}
						disabled={save.isPending}
						icon={<RotateCcwIcon />}
						label="Undo"
						look="ghost"
						name={`${label}: undo, back to ${before}`}
						onClick={() =>
							undo.mutate(
								{ id: setting.id },
								{
									// The button goes away: the keyboard stays in this row.
									onSuccess: () =>
										row.current
											?.querySelector<HTMLElement>(CONTROL)
											?.focus({ preventScroll: true }),
								}
							)
						}
					/>
				) : null}
				<Control
					id={id}
					label={label}
					onSave={(value, settled) =>
						save.mutate({ id: setting.id, value }, { onSettled: settled })
					}
					setting={setting}
					value={save.isPending ? save.variables.value : setting.value}
				/>
			</div>
		</div>
	);
}
