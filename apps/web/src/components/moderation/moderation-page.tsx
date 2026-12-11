"use client";

import { useState } from "react";

import { ModerationConsole } from "./moderation-console";
import { apiSource, createSampleSource } from "./moderation-source";

/** The live console (admin) or the sample-data one (dev preview). */
export function ModerationPage({ sample = false }: { sample?: boolean }) {
	const [source] = useState(() => (sample ? createSampleSource() : apiSource));
	return <ModerationConsole source={source} />;
}
