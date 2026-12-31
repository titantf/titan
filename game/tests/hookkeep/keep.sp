// The weapon hooks of titan-server alone, for hookkeep.sh. With HOOKKEEP_TEST_BEFORE it is the version before #5181.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include "../../tf/addons/sourcemod/scripting/titan-server/hookkeep.sp"

public void OnPluginStart()
{
#if defined HOOKKEEP_TEST_BEFORE
	g_bHookKeepCheck = false;
#endif
	HookKeep_Init();
}

public void OnEntityCreated(int entity, const char[] classname)
{
	HookKeep_OnEntityCreated(entity, classname);
}

public void OnGameFrame()
{
	static int done;
	if (g_hHookKeepClasses.Length != done)
	{
		done = g_hHookKeepClasses.Length;
		LogMessage("HOOKKEEP classes=%d", done);
	}
}
