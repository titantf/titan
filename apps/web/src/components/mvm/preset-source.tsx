"use client";

// Where pieces of Valve's missions come from and go to (#1436): the mission
// that is open in the editor, and the mission that is picked to take from.

import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import type { Mission } from "@/lib/mvm/mission";

import { TOUCH_ROW } from "./fields";
import { PresetMissions } from "./preset-missions";

interface PresetTarget {
	mission: Mission;
	onChange: (mission: Mission) => void;
}

const Target = createContext<PresetTarget | null>(null);

/**
 * The open mission. A piece can bring templates and #base files along, which
 * belong to the mission and not to the wave it is added in.
 */
export function PresetTargetProvider({
	children,
	mission,
	onChange,
}: PresetTarget & { children: ReactNode }) {
	const value = useMemo(() => ({ mission, onChange }), [mission, onChange]);
	return <Target.Provider value={value}>{children}</Target.Provider>;
}

export const usePresetTarget = () => useContext(Target);

function PickedMission({
	children,
	onBack,
	otherMap,
	source,
}: {
	children: ReactNode;
	onBack: () => void;
	/** Whether it is made for another map than the open mission. */
	otherMap: boolean;
	source: Mission;
}) {
	const back = useRef<HTMLButtonElement>(null);
	// The card that was pressed is gone: focus goes on, and scrolls up, here.
	useEffect(() => back.current?.focus(), []);
	return (
		<div className="grid gap-5">
			<div className="grid justify-items-start gap-2">
				<Button
					className={TOUCH_ROW}
					onClick={onBack}
					ref={back}
					size="sm"
					variant="secondary"
				>
					<ArrowLeftIcon data-icon="inline-start" />
					All missions
				</Button>
				<h3 className="font-semibold text-base">{source.name}</h3>
				{otherMap ? (
					<p className="text-muted-foreground text-sm">
						Made for {source.map}. Every map names its own spawn points, so
						check where the robots enter after you add them.
					</p>
				) : null}
			</div>
			{children}
		</div>
	);
}

/** Pick one of Valve's missions, then something out of it. */
export function PresetSource({
	children,
	map,
}: {
	children: (source: Mission) => ReactNode;
	/** The open mission's map. */
	map: string;
}) {
	const [source, setSource] = useState<Mission | null>(null);
	return (
		<>
			{/* Hidden, not gone: Back finds the search as it was. */}
			<div hidden={source !== null}>
				<PresetMissions onOpen={setSource} />
			</div>
			{source ? (
				<PickedMission
					onBack={() => setSource(null)}
					otherMap={source.map !== map}
					source={source}
				>
					{children(source)}
				</PickedMission>
			) : null}
		</>
	);
}
