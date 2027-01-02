// The old Freak Fortress 2 natives that plugins/tf2x10.sp calls (#tryinclude <freak_fortress_2>):
// without it tf2x10 compiled its FF2 code out, so the boss team got x10 weapon stats on top of the
// boss configs. With it x10 leaves the boss team alone while FF2 runs (ShouldDisableWeapons). The charge
// (rage) and outline natives are for tf2x10/boss.sp (titantf/titan#6298).
// FF2 Rewrite 1.3.319 still registers them (core/natives_old.sp, library "freak_fortress_2").
// tf2x10 includes this with REQUIRE_PLUGIN off and marks every native optional (titantf/titan#626).
#if defined _FF2_included
	#endinput
#endif
#define _FF2_included

native bool FF2_IsFF2Enabled();
native int FF2_GetBossIndex(int client);
native int FF2_GetBossTeam();
native int FF2R_GetClientMinion(int client); // above 0: a boss summoned this player
native float FF2_GetBossCharge(int boss, int slot);
native void FF2_SetBossCharge(int boss, int slot, float value);
// The seconds that the client's outline still shows, and a new time: from now on with time2, or time1 added without it.
native float FF2_GetClientGlow(int client);
native void FF2_SetClientGlow(int client, float time1, float time2 = -1.0);

public SharedPlugin __pl_FF2 =
{
	name = "freak_fortress_2",
	file = "freak_fortress_2.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};
