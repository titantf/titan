"use client";

import { ZoneText } from "@/components/core/zone-text";

import { formatEventRange } from "./utils";

/** An event's dates and hours in one line, in the viewer's zone. */
export function EventRange({
	event,
}: {
	event: Parameters<typeof formatEventRange>[0];
}) {
	return <ZoneText>{() => formatEventRange(event)}</ZoneText>;
}
