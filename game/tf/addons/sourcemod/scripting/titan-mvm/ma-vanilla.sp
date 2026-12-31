// titan-mvm: Machine Attacks features on the other MvM maps (#307).
//
// Machine Attacks (mvm_ma_ maps) has features that need nothing of its maps, and features that
// are the maps' own entities. The first kind runs on the other maps too, with its own settings:
//   - Chaos mode (chaos.sp): the !chaos vote runs in every MvM game (#1645), titan_mvm_chaos;
//   - progress scaling (scale.sp, #139): titan_mvm_scale_progress 2, or 1 with the extended upgrades;
//   - the !upgrades menu (upgrade-menu.sp): any map that switches to a custom upgrade list;
//   - mission challenges (titan-mvm-challenges): a configs/mvm-challenges/<map>.cfg per map.
//   - the buff briefcase (ma-bonus.sp, #1792): the plugin's own, as the maps have no buff intel.
// Machine Attacks maps only, as they are the maps' entities or story: the buff intel (ma-intel.sp,
// the maps' RED item_teamflags), the episode 7 and 8 upgrade lists (the maps' logic switches the
// station to scripts/ma_pu), the story boss (titan-legends), the episode XP (titan-economy) and
// the Machine Attacks challenge checklists (the maps' outputs).
//
// Each map start logs which of them run on the map.
//
// The other way round, Machine Attacks maps keep every robot (#1345): the player-count cut of
// scale.sp (fewer plain robots per wave and fewer alive at once below 6 defenders) is off there,
// as their one long wave spawns in big groups that a small team saw trickle in. Robot health and
// damage still follow the defenders. titan_mvm_scale_ma_count 1 turns the cut back on there.

#include "titan-mvm/ma-robots.sp"
#include "titan-mvm/ma-pens.sp"

static ConVar g_cvScaleMaCount;

void MaVanilla_Init()
{
	g_cvScaleMaCount = CreateConVar("titan_mvm_scale_ma_count", "0", "Fewer robots per wave and alive at once below 6 defenders (titan_mvm_scale_count, titan_mvm_scale_alive) also on Machine Attacks maps (0 off: they keep every robot and the server's tf_mvm_max_invaders)", _, true, 0.0, true, 1.0);
	g_cvScaleMaCount.AddChangeHook(Scale_OnCvarChanged);
	MaRobots_Init();
	MaPens_Init();
}

/** The player-count robot cut (scale.sp, scale-wave.sp) runs on this map: off on Machine Attacks maps (#1345). */
bool Scale_CountOn()
{
	return (g_cvScaleMaCount != null && g_cvScaleMaCount.BoolValue) || !Mvm_MapContains("mvm_ma_");
}

void MaVanilla_OnConfigsExecuted()
{
	// The map's own configs may still be on their way: log once they ran.
	CreateTimer(2.0, Timer_MaVanillaLog, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_MaVanillaLog(Handle timer)
{
	if (!Mvm_Playing())
	{
		return Plugin_Stop;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	bool ma = Mvm_MapContains("mvm_ma_");
	ConVar progress = FindConVar("titan_mvm_scale_progress");
	int mode = progress == null ? 0 : progress.IntValue;
	bool progressOn = mode == 2 || (mode == 1 && (ma || UpExt_On()));
	LogMessage("Machine Attacks features (#307) on %s (%s): Chaos vote %s, progress scaling %s, !upgrades menu on, buff intel %s, buff briefcase (#1792) %s",
		map, ma ? "Machine Attacks map" : "other map",
		Chaos_Here() ? "on" : "off", progressOn ? "on" : "off", ma ? "on" : "off (needs the map's flags)", MaBonus_Here() ? "on" : "off");
	if (ma)
	{
		ConVar invaders = FindConVar("tf_mvm_max_invaders");
		LogMessage("MvM scale on %s (#1345): player-count robot cut %s on this Machine Attacks map (titan_mvm_scale_ma_count %d): %s, at most %d robots alive at once; robot health and damage still follow the defenders",
			map, Scale_CountOn() ? "on" : "off", g_cvScaleMaCount.IntValue,
			Scale_CountOn() ? "fewer plain robots per wave below 6 defenders" : "every robot of the mission spawns", invaders == null ? 0 : invaders.IntValue);
	}
	return Plugin_Stop;
}
