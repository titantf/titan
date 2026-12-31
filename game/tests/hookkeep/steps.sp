// The steps of hookkeep.sh: weapons without an owner, and other hooks that take the memory DHooks has just freed.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <dhooks>

static const char WEAPONS[][] = { "tf_weapon_bat", "tf_weapon_shovel", "tf_weapon_scattergun", "tf_weapon_rocketlauncher" };

DynamicHook g_hHooks[24];

public void OnPluginStart()
{
	RegServerCmd("hk_weapons", Cmd_Weapons);
	RegServerCmd("hk_reuse", Cmd_Reuse);
	RegServerCmd("hk_say", Cmd_Say);
}

public void OnMapStart()
{
	LogMessage("STEP ready");
}

public Action Cmd_Weapons(int args)
{
	for (int i = 0; i < sizeof(WEAPONS); i++)
	{
		CreateEntityByName(WEAPONS[i]);
	}
	LogMessage("STEP weapons");
	return Plugin_Handled;
}

/** Hooks with other parameters, each with its own code, on a class of weapon that the other steps do not use. */
public Action Cmd_Reuse(int args)
{
	GameData conf = new GameData("sm-tf2.games");
	int offset = conf.GetOffset("CalcIsAttackCriticalHelper");
	delete conf;
	Address bow = GetEntityAddress(CreateEntityByName("tf_weapon_compound_bow"));
	int added;
	for (int i = 0; i < sizeof(g_hHooks); i++)
	{
		g_hHooks[i] = new DynamicHook(offset, HookType_Raw, ReturnType_Int, ThisPointer_Address);
		for (int j = 0; j <= i % 12; j++)
		{
			g_hHooks[i].AddParam(i < 12 ? HookParamType_Int : HookParamType_Float);
		}
		added += g_hHooks[i].HookRaw(Hook_Pre, bow, Hook_Nothing) != INVALID_HOOK_ID ? 1 : 0;
	}
	LogMessage("STEP reuse hooks=%d", added);
	return Plugin_Handled;
}

public MRESReturn Hook_Nothing(Address weapon, DHookReturn result, DHookParam params)
{
	return MRES_Ignored;
}

public Action Cmd_Say(int args)
{
	char text[64];
	GetCmdArgString(text, sizeof(text));
	LogMessage("STEP %s", text);
	return Plugin_Handled;
}
