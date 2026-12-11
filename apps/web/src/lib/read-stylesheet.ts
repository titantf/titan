/**
 * A stylesheet's text with its local `@import "./part.css";` lines replaced
 * by the parts, in order, as Tailwind inlines them in the build. For tests
 * that check a rule exists in a sheet split into parts (announce.css,
 * backdrops.css). Node only: never import it from app code.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const LOCAL_IMPORT_RE = /^@import\s+"(?<path>\.{1,2}\/[^"]+\.css)";\s*$/gmu;

export function readStylesheet(file: string): string {
	const text = readFileSync(file, "utf8");
	return text.replace(LOCAL_IMPORT_RE, (_line, part: string) =>
		readStylesheet(resolve(dirname(file), part))
	);
}
