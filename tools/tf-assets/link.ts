// Points apps/web/public/assets/tf at the converted TF2 assets, which live
// outside git because they are Valve's files and run to hundreds of MB.
//
//   bun tools/tf-assets/link.ts [asset folder]
//
// The folder defaults to TF_ASSETS, then E:\party-tf\assets (what
// pipeline.py writes). On Windows this makes a junction, so no admin rights
// are needed.

import { existsSync, lstatSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const link = join(root, "apps/web/public/assets/tf");
const target = resolve(
	process.argv[2] ?? process.env.TF_ASSETS ?? "E:\\party-tf\\assets"
);

if (!existsSync(join(target, "classes"))) {
	console.error(`No classes/ in ${target}. Run pipeline.py first.`);
	process.exit(1);
}

if (existsSync(link) || lstatSync(link, { throwIfNoEntry: false })) {
	if (!lstatSync(link).isSymbolicLink()) {
		console.error(`${link} is a real folder. Move it away first.`);
		process.exit(1);
	}
	rmSync(link);
}

mkdirSync(dirname(link), { recursive: true });
symlinkSync(target, link, "junction");
console.log(`${link} -> ${target}`);
