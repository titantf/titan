// The steps of hookkeep.sh: weapons without an owner, and other hooks that take the memory DHooks has just freed.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <dhooks>

static const char WEAPONS[][] = { "tf_weapon_bat", "tf_weapon_shovel", "tf_weapon_scattergun", "tf_weapon_rocketlauncher" };

DynamicHook g_hHooks[24];
int g_iReuse;             // each time other parameters: the same ones would share the code that is there
Address g_NextBow;        // set: at the first entity that the next map change removes
bool g_bMapEnds;

public void OnPluginStart()
{
	RegServerCmd("hk_weapons", Cmd_Weapons);
	RegServerCmd("hk_short", Cmd_Short);
	RegServerCmd("hk_reuse", Cmd_Reuse);
	RegServerCmd("hk_reuse_next", Cmd_ReuseNext);
	RegServerCmd("hk_say", Cmd_Say);
}

public void OnMapStart()
{
	g_bMapEnds = false;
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

/** A weapon that is gone at once, as on TF2Ware (#6341). */
public Action Cmd_Short(int args)
{
	RemoveEntity(CreateEntityByName("tf_weapon_knife"));
	return Plugin_Handled;
}

/** Hooks with other parameters, each with its own code, on a class of weapon that the other steps do not use. */
public Action Cmd_Reuse(int args)
{
	Reuse(GetEntityAddress(CreateEntityByName("tf_weapon_compound_bow")));
	return Plugin_Handled;
}

/** The same during the map change: SourceMod has unloaded the changed plugins, and the weapons are still there. */
public Action Cmd_ReuseNext(int args)
{
	g_NextBow = GetEntityAddress(CreateEntityByName("tf_weapon_compound_bow"));
	return Plugin_Handled;
}

public void OnMapEnd()
{
	g_bMapEnds = true;
}

public void OnEntityDestroyed(int entity)
{
	if (g_bMapEnds && g_NextBow != Address_Null)
	{
		Address bow = g_NextBow;
		g_NextBow = Address_Null;
		Reuse(bow);
	}
}

void Reuse(Address bow)
{
	GameData conf = new GameData("sm-tf2.games");
	int offset = conf.GetOffset("CalcIsAttackCriticalHelper");
	delete conf;
	int added;
	for (int i = 0; i < sizeof(g_hHooks); i++)
	{
		g_hHooks[i] = new DynamicHook(offset, HookType_Raw, ReturnType_Int, ThisPointer_Address);
		for (int j = 0; j <= i % 12; j++)
		{
			g_hHooks[i].AddParam(Param(i < 12, j));
		}
		added += g_hHooks[i].HookRaw(Hook_Pre, bow, Hook_Nothing) != INVALID_HOOK_ID ? 1 : 0;
	}
	g_iReuse++;
	LogMessage("STEP reuse hooks=%d", added);
}

HookParamType Param(bool firstHalf, int place)
{
	if (g_iReuse % 2 == 0)
	{
		return firstHalf ? HookParamType_Int : HookParamType_Float;
	}
	return firstHalf ? HookParamType_Bool : place == 0 ? HookParamType_Float : HookParamType_Int;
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
