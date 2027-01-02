// The one timeline of everything with stages (#7003), as on the website
// (packages/site components/steps): a thin line, a round node for each stage.
// What a stage is comes from @hype/contracts/steps. Plain amounts stay bars.
import Ionicons from "@expo/vector-icons/Ionicons";
import {
	type Level,
	type Segment,
	type StepState,
	segmentState,
	stopWords,
} from "@hype/contracts/steps";
import { useThemeColor } from "heroui-native/hooks";
import { cn } from "heroui-native/utils";
import { type ReactNode, useEffect, useRef } from "react";
import { type LayoutRectangle, ScrollView, Text, View } from "react-native";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withTiming,
} from "react-native-reanimated";
import { Circle, Svg } from "react-native-svg";

/** Widths of a node, a milestone, its ring and the strokes. */
const SIZES = {
	md: { big: 38, line: 2, node: 28, ring: 6, stroke: 2.5 },
	sm: { big: 18, line: 2, node: 14, ring: 3, stroke: 1.5 },
} as const;
type Size = keyof typeof SIZES;

const FILL_MS = 300;

/**
 * Follows `to` from where it was, and starts there. The line goes first, then
 * the tick. With reduced motion it only changes.
 */
function useEased(to: number, delay = 0) {
	const shown = useSharedValue(to);
	useEffect(() => {
		shown.set(withDelay(delay, withTiming(to, { duration: FILL_MS })));
	}, [delay, shown, to]);
	return shown;
}

/** The line to the next node, `fill` (0 to 1) of it filled; null: only room. */
function Line({
	done,
	down = false,
	fill,
}: {
	done: boolean;
	down?: boolean;
	fill: number | null;
}) {
	const shown = useEased(fill ?? 0);
	const long = useAnimatedStyle(() => {
		const size = `${shown.get() * 100}%` as const;
		return down ? { height: size, width: 2 } : { height: 2, width: size };
	});
	const [success, foreground] = useThemeColor(["success", "foreground"]);
	return (
		<View
			className={cn(
				"flex-1 overflow-hidden",
				fill === null ? undefined : "bg-surface-tertiary"
			)}
			style={down ? { minHeight: 6, width: 2 } : { height: 2, minWidth: 4 }}
		>
			<Animated.View
				style={[{ backgroundColor: done ? success : foreground }, long]}
			/>
		</View>
	);
}

/** The ring of the current stage: filled as far as it is. */
function Ring({
	share,
	size,
	stroke,
}: {
	share: number;
	size: number;
	stroke: number;
}) {
	const foreground = useThemeColor("foreground");
	const r = (size - stroke) / 2;
	const round = 2 * Math.PI * r;
	const circle = {
		cx: size / 2,
		cy: size / 2,
		fill: "none",
		r,
		stroke: foreground,
		strokeWidth: stroke,
	};
	return (
		<Svg
			height={size}
			style={{ left: 0, position: "absolute", top: 0 }}
			width={size}
		>
			<Circle {...circle} strokeOpacity={0.35} />
			<Circle
				{...circle}
				strokeDasharray={[round * share, round]}
				transform={`rotate(-90 ${size / 2} ${size / 2})`}
			/>
		</Svg>
	);
}

const NODE_LOOK: Record<StepState, string> = {
	current: "bg-surface-tertiary",
	done: "bg-success",
	locked: "bg-surface-tertiary",
	next: "",
};

interface Node extends Level {
	/** A milestone, or the last stage: larger. */
	big?: boolean;
	/** Its number, in the circle until it is done. */
	mark?: number;
}

/** What stands in the circle: a tick, a lock or its number. */
function Mark({ mark, reached, size, state }: Node & { size: Size }) {
	const [onDone, muted] = useThemeColor(["success-foreground", "muted"]);
	const shown = useEased(state === "done" ? 1 : 0, FILL_MS);
	const pop = useAnimatedStyle(() => ({
		opacity: shown.get(),
		transform: [{ scale: 0.3 + 0.7 * shown.get() }],
	}));
	const icon = size === "md" ? 16 : 10;
	if (state === "done") {
		return (
			<Animated.View style={pop}>
				<Ionicons color={onDone} name="checkmark-sharp" size={icon} />
			</Animated.View>
		);
	}
	if (state === "locked") {
		return <Ionicons color={muted} name="lock-closed" size={icon - 3} />;
	}
	return size === "md" && mark !== undefined ? (
		<Text
			className={cn(
				"font-semibold text-xs tabular-nums",
				state === "next" && "text-muted",
				state === "current" && (reached ? "text-background" : "text-foreground")
			)}
			maxFontSizeMultiplier={1.2}
		>
			{mark}
		</Text>
	) : null;
}

function StepNode({ size, ...node }: Node & { size: Size }) {
	const { big, reached, share, state } = node;
	const sizes = SIZES[size];
	const width = big ? sizes.big : sizes.node;
	const current = state === "current";
	const outer = current ? width + 2 * sizes.ring : width;
	const muted = useThemeColor("muted");
	return (
		<View
			className="items-center justify-center"
			style={{ height: outer, width: outer }}
		>
			{current ? (
				<Ring share={reached ? 1 : share} size={outer} stroke={sizes.stroke} />
			) : null}
			<View
				className={cn(
					"items-center justify-center rounded-full",
					current && reached ? "bg-foreground" : NODE_LOOK[state]
				)}
				style={[
					{ height: width, width },
					state === "next" && { borderColor: muted, borderWidth: sizes.line },
				]}
			>
				<Mark {...node} size={size} />
			</View>
		</View>
	);
}

const firstHalf = (fill: number) => Math.min(1, fill * 2);
const lastHalf = (fill: number) => Math.max(0, fill * 2 - 1);

/** Scrolls to the current stage once, when both it and the box are laid out. */
function useOpenAtCurrent(down: boolean) {
	const scroll = useRef<ScrollView>(null);
	const box = useRef<LayoutRectangle>(null);
	const here = useRef<LayoutRectangle>(null);
	const opened = useRef(false);
	const open = () => {
		const at = here.current;
		const room = box.current;
		if (opened.current || !(at && room)) {
			return;
		}
		opened.current = true;
		const to = down
			? { y: Math.max(0, at.y + at.height / 2 - room.height / 2) }
			: { x: Math.max(0, at.x + at.width / 2 - room.width / 2) };
		scroll.current?.scrollTo({ ...to, animated: false });
	};
	return {
		onBox: (layout: LayoutRectangle) => {
			box.current = layout;
			open();
		},
		onHere: (layout: LayoutRectangle) => {
			here.current = layout;
			open();
		},
		scroll,
	};
}

export interface TimelineStop extends Node {
	id: string;
	/** Straight above and below its node; down the screen, both beside it. */
	over?: ReactNode;
	under?: ReactNode;
}

interface TimelineProps {
	label: string;
	/** How far the first stage is, 0 to 1: the line starts at zero. */
	lead?: number;
	/** What one stage is called, for screen readers. */
	noun: string;
	stops: readonly TimelineStop[];
}

/** The stage that opens in sight: the current one, or the first ahead. */
function currentOf(stops: readonly TimelineStop[]): number {
	const at = stops.findIndex(({ state }) => state !== "done");
	return at < 0 ? stops.length - 1 : at;
}

function wordsOf(
	stop: TimelineStop,
	i: number,
	{ noun, stops }: Pick<TimelineProps, "noun" | "stops">
) {
	return stopWords(noun, stop.mark ?? i + 1, stops.length, stop);
}

/**
 * Stages side by side with their names and rewards. Nodes keep their size:
 * when they do not fit, it scrolls sideways and opens on the current one.
 */
export function Timeline({ label, lead, noun, stops }: TimelineProps) {
	const { onBox, onHere, scroll } = useOpenAtCurrent(false);
	const at = currentOf(stops);
	const last = stops.length - 1;
	return (
		<ScrollView
			accessibilityLabel={label}
			contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 8 }}
			horizontal
			onLayout={(event) => onBox(event.nativeEvent.layout)}
			ref={scroll}
			showsHorizontalScrollIndicator={false}
		>
			{stops.map((stop, i) => {
				const { id, over, share, state, under } = stop;
				const into = i === 0 ? (lead ?? null) : (stops[i - 1]?.share ?? 0);
				return (
					<View
						className="flex-1 items-center gap-2"
						key={id}
						onLayout={
							i === at ? (event) => onHere(event.nativeEvent.layout) : undefined
						}
						style={{ minWidth: 104 }}
					>
						{over}
						<View
							accessibilityLabel={wordsOf(stop, i, { noun, stops })}
							accessible
							className="w-full flex-row items-center"
							style={{ height: SIZES.md.big + 2 * SIZES.md.ring }}
						>
							<Line
								done={state === "done" || state === "current"}
								fill={into === null ? null : lastHalf(into)}
							/>
							<StepNode
								{...stop}
								big={stop.big || i === last}
								mark={stop.mark ?? i + 1}
								size="md"
							/>
							<Line
								done={state === "done"}
								fill={i === last ? null : firstHalf(share)}
							/>
						</View>
						<View className="items-center gap-2 px-1">{under}</View>
					</View>
				);
			})}
		</ScrollView>
	);
}

/**
 * Stages down the screen, the line at the left. With `height` it scrolls in
 * its own box and opens at the current one.
 */
export function TimelineDown({
	height,
	label,
	lead,
	noun,
	size = "md",
	stops,
}: TimelineProps & { height?: number; size?: Size }) {
	const { onBox, onHere, scroll } = useOpenAtCurrent(true);
	const at = currentOf(stops);
	const last = stops.length - 1;
	const rail = SIZES[size].big + 2 * SIZES[size].ring;
	const rows = stops.map((stop, i) => {
		const { id, over, share, state, under } = stop;
		const into = i === 0 ? (lead ?? null) : (stops[i - 1]?.share ?? 0);
		return (
			<View
				className={cn(
					"flex-row gap-3 rounded-lg",
					size === "md" && state === "current" && "bg-surface"
				)}
				key={id}
				onLayout={
					i === at ? (event) => onHere(event.nativeEvent.layout) : undefined
				}
				style={size === "md" ? { minHeight: 64 } : undefined}
			>
				<View
					accessibilityLabel={wordsOf(stop, i, { noun, stops })}
					accessible
					className="items-center"
					style={{ width: rail }}
				>
					<Line
						done={state === "done" || state === "current"}
						down
						fill={into === null ? null : lastHalf(into)}
					/>
					<StepNode
						{...stop}
						big={stop.big || i === last}
						mark={stop.mark ?? i + 1}
						size={size}
					/>
					<Line
						done={state === "done"}
						down
						fill={i === last ? null : firstHalf(share)}
					/>
				</View>
				<View className="flex-1 justify-center gap-1 py-2 pr-3">
					{over}
					{under}
				</View>
			</View>
		);
	});
	return height === undefined ? (
		<View accessibilityLabel={label}>{rows}</View>
	) : (
		<ScrollView
			accessibilityLabel={label}
			nestedScrollEnabled
			onLayout={(event) => onBox(event.nativeEvent.layout)}
			ref={scroll}
			style={{ maxHeight: height }}
		>
			{rows}
		</ScrollView>
	);
}

/** Only the nodes, in one row, with their numbers: days of a streak. */
export function StepRow({
	label,
	segments,
}: {
	label: string;
	segments: readonly Segment[];
}) {
	const last = segments.length - 1;
	return (
		<View
			accessibilityLabel={label}
			accessible
			className="flex-row items-center"
		>
			{segments.flatMap((segment, i) => {
				const { done, id, mark, reached = false, share } = segment;
				const node = (
					<StepNode
						big={segment.big || i === last}
						key={id}
						mark={mark ?? i + 1}
						reached={reached}
						share={share ?? 0}
						size="md"
						state={segmentState(segment)}
					/>
				);
				return i === last
					? [node]
					: [
							node,
							<Line
								done={done}
								fill={done ? 1 : (share ?? 0)}
								key={`${id}-line`}
							/>,
						];
			})}
		</View>
	);
}
