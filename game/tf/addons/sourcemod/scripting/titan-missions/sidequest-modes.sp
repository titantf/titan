// titan-missions: the modes each team contract kind fits (#1663), the one place
// that says so. The draw, sm_forcecontract and the pool's log line read it.
// Included by sidequest-rules.sp, so every test of the rules has it. A kind
// without modes fails tests/test-titan-missions-sq-modes.sp. Everything is `stock`.
//
// A kind that needs an opposing player team is SQ_FIT_NORMAL only: on MvM (x10
// and x1000 too) and Attack on Teufort all players share one team.
//
// A Machine Attacks map tells a story from place to place (#7009): only a kind without a marker, and that
// needs no hatch, no Tank route, no waves and no team that stays in one spot, is SQ_FIT_STORY.

#define SQ_FIT_NORMAL 1  // servers with player teams
#define SQ_FIT_MVM 2     // Mann vs. Machine, x10 and x1000 too
#define SQ_FIT_ONETEAM 4 // Attack on Teufort and other modes with one player team and no waves
#define SQ_FIT_STORY 8   // Machine Attacks, in place of SQ_FIT_MVM
#define SQ_FIT_ALL (SQ_FIT_NORMAL | SQ_FIT_MVM | SQ_FIT_ONETEAM)

/** By kind, in the order of the SQ_KIND_* ids. */
stock const int g_iSqKindModes[SQ_KIND_COUNT] = {
	SQ_FIT_ALL,                 // escort
	SQ_FIT_ALL,                 // protect
	SQ_FIT_ALL,                 // defend
	SQ_FIT_ALL,                 // destroy
	SQ_FIT_ALL,                 // capture
	SQ_FIT_ALL,                 // extract
	SQ_FIT_ALL,                 // line
	SQ_FIT_ALL,                 // crits
	SQ_FIT_MVM,                 // noupgrades
	SQ_FIT_MVM,                 // giant
	SQ_FIT_MVM,                 // money
	SQ_FIT_MVM,                 // buster
	SQ_FIT_ALL,                 // medic
	SQ_FIT_MVM,                 // nest
	SQ_FIT_NORMAL,              // hotzone
	SQ_FIT_NORMAL,              // crate
	SQ_FIT_NORMAL,              // wanted
	SQ_FIT_NORMAL,              // king
	SQ_FIT_NORMAL,              // wager
	SQ_FIT_NORMAL,              // pumpkin
	SQ_FIT_NORMAL,              // goldrush
	SQ_FIT_NORMAL,              // ducks
	SQ_FIT_NORMAL,              // heist
	SQ_FIT_NORMAL,              // cart
	SQ_FIT_NORMAL | SQ_FIT_MVM, // defuse, with robots only during a wave
	SQ_FIT_MVM,                 // tank
	SQ_FIT_MVM,                 // sniper
	SQ_FIT_NORMAL | SQ_FIT_MVM, // supply, with robots only during a wave
	SQ_FIT_ALL,                 // laststand
	SQ_FIT_ALL,                 // fort
	SQ_FIT_NORMAL,              // target
	SQ_FIT_ALL | SQ_FIT_STORY,  // quiz
	SQ_FIT_ALL | SQ_FIT_STORY,  // typeword
	SQ_FIT_ALL | SQ_FIT_STORY,  // math
	SQ_FIT_ALL | SQ_FIT_STORY,  // mathlong
	SQ_FIT_NORMAL,              // class, a class change costs upgrades elsewhere
	SQ_FIT_ALL | SQ_FIT_STORY,  // taunt
	SQ_FIT_NORMAL,              // build, needs an Engineer, so a class change too
	SQ_FIT_ALL | SQ_FIT_STORY,  // killtype
	SQ_FIT_ALL | SQ_FIT_STORY,  // pack
	SQ_FIT_ALL | SQ_FIT_STORY,  // memory
	SQ_FIT_ALL | SQ_FIT_STORY,  // seen
	SQ_FIT_ALL | SQ_FIT_STORY,  // unseen
	SQ_FIT_ALL | SQ_FIT_STORY,  // sentence
	SQ_FIT_ALL | SQ_FIT_STORY,  // reverse
	SQ_FIT_NORMAL               // simon, the shared-cheat rules of its item (#1245)
};

/** `kind` works in `mode` (one SQ_FIT_*). */
stock bool SideQuest_FitsMode(int kind, int mode)
{
	return (g_iSqKindModes[kind] & mode) != 0;
}

/** Kinds that need MvM's robots and waves (#1086, #1087, #1088, #1090, #1181, #1182, #1183). */
stock bool SideQuest_MvMOnly(int kind)
{
	return g_iSqKindModes[kind] == SQ_FIT_MVM;
}

/** "MvM" for the server log, at most 16 bytes. */
stock void SideQuest_ModeName(int mode, char[] out, int maxlen)
{
	if (mode == SQ_FIT_STORY)
	{
		strcopy(out, maxlen, "story map");
		return;
	}
	strcopy(out, maxlen, mode == SQ_FIT_MVM ? "MvM" : (mode == SQ_FIT_ONETEAM ? "one player team" : "normal"));
}

/** Why `kind` does not run in `mode`, for sm_forcecontract and the server log (at most 96 bytes). */
stock void SideQuest_MisfitWhy(int kind, int mode, char[] out, int maxlen)
{
	if (mode == SQ_FIT_STORY && SideQuest_FitsMode(kind, SQ_FIT_MVM))
	{
		strcopy(out, maxlen, "not on a story map: it needs a hatch, a route, waves or the team in one place");
		return;
	}
	char here[16];
	strcopy(here, sizeof(here), mode == SQ_FIT_MVM || mode == SQ_FIT_STORY ? "MvM" : "this mode");
	if (SideQuest_MvMOnly(kind))
	{
		strcopy(out, maxlen, "MvM only: this kind needs the robots and waves of Mann vs. Machine");
	}
	else if (kind == SQ_KIND_CLASS || kind == SQ_KIND_BUILD)
	{
		strcopy(out, maxlen, "it needs a class change, which costs upgrades");
	}
	else if (g_iSqKindModes[kind] == SQ_FIT_NORMAL)
	{
		FormatEx(out, maxlen, "it needs two player teams, %s has one", here);
	}
	else
	{
		FormatEx(out, maxlen, "it needs a wave, %s has none", here);
	}
}
