// Preloaded by `bun test` (bunfig.toml), once per process.
//
// The skeleton engine is a part of its own (components/site/skullet.tsx). In the
// site a page shows the loading text until it is in. Outside a Next build
// `next/dynamic` draws nothing at all until then, so a test that looks for a
// "Loading …" text only passed when an earlier file had loaded the engine in
// time (#6855). Here every test starts with the engine in.
import Loadable from "next/dist/shared/lib/loadable.shared-runtime";

import "@/components/site/skullet";

await Loadable.preloadAll();
