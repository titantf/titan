// titan-server: hooks on weapons stay in place when the last weapon of a kind goes (titantf/titan#2632).
//
// A hook on a weapon changes one entry in the function table that all weapons of its class share. Metamod changes it with
// the first hook of a class and changes it back with the last one, and each time it reads the whole memory list of the
// server (/proc/self/maps) first. At a round start all players lose their weapons and get new ones, so this happened
// dozens of times within a few frames: a third of a freeze of 160 ms. Most of it was SourceMod's own critical hit hook,
// which is on as soon as one plugin has TF2_CalcIsAttackCritical.
//
// So the first weapon of each class gets a hook of ours that does nothing and is never taken off. The entry then stays
// as it is, and the other hooks come and go without a look at the memory. Our hook is tied to the address of that one
// weapon, so it does not run for any other.
//
// SourceMod's hook has to be on an entry before ours (titantf/titan#5181). Metamod calls the code of the first one again
// when the last hook goes, and DHooks frees our code as soon as this plugin is unloaded, so with ours first a plugin
// update could stop the server. SourceMod's hook is on while any plugin has TF2_CalcIsAttackCritical, so this file has it.

#include <tf2>
#include <dhooks>

// SourceMod's own file: these are the two functions its critical hit hook uses.
#define HOOKKEEP_GAMEDATA "sm-tf2.games"

DynamicHook g_hHookKeep[2];
ArrayList g_hHookKeepClasses;   // function table of each class that is done
ArrayList g_hHookKeepIds;       // our first hook on each

void HookKeep_Init()
{
	g_hHookKeepClasses = new ArrayList();
	g_hHookKeepIds = new ArrayList();
	GameData conf = new GameData(HOOKKEEP_GAMEDATA);
	if (conf == null)
	{
		return;
	}
	int crits = conf.GetOffset("CalcIsAttackCriticalHelper");
	int noCrits = conf.GetOffset("CalcIsAttackCriticalHelperNoCrits");
	delete conf;
	if (crits == -1 || noCrits == -1)
	{
		LogMessage("Weapon hooks: SourceMod's critical hit functions were not found, round starts stay slow (#2632)");
		return;
	}
	g_hHookKeep[0] = new DynamicHook(crits, HookType_Raw, ReturnType_Bool, ThisPointer_Address);
	g_hHookKeep[1] = new DynamicHook(noCrits, HookType_Raw, ReturnType_Bool, ThisPointer_Address);
	LogMessage("Weapon hooks: they stay in place between rounds (#2632)");
}

void HookKeep_OnEntityCreated(int entity, const char[] classname)
{
	if (g_hHookKeep[1] == null || entity <= MaxClients || strncmp(classname, "tf_weapon_", 10) != 0
		|| g_hHookKeepClasses.FindValue(HookKeep_Class(entity)) != -1)
	{
		return;
	}
	// A frame later SourceMod has its own hook on it, and ours only joins.
	RequestFrame(HookKeep_NextFrame, EntIndexToEntRef(entity));
}

public void HookKeep_NextFrame(int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity != INVALID_ENT_REFERENCE)
	{
		HookKeep_Add(entity);
	}
}

/** True when this weapon is the first of its class and now has our hook. */
bool HookKeep_Add(int entity)
{
	int table = HookKeep_Class(entity);
	if (g_hHookKeepClasses.FindValue(table) != -1 || !HasEntProp(entity, Prop_Send, "m_flEnergy")) // CTFWeaponBase
	{
		return false;
	}
	Address weapon = GetEntityAddress(entity);
	int id = g_hHookKeep[0].HookRaw(Hook_Pre, weapon, HookKeep_Nothing);
	// DHooks answers with the old hook when a removed weapon had the same address: then the next one of this class.
	if (id == INVALID_HOOK_ID || g_hHookKeepIds.FindValue(id) != -1)
	{
		return false;
	}
	g_hHookKeep[1].HookRaw(Hook_Pre, weapon, HookKeep_Nothing);
	g_hHookKeepIds.Push(id);
	g_hHookKeepClasses.Push(table);
	return true;
}

/** The address of the class's function table: the first thing in every object of the game. */
static int HookKeep_Class(int entity)
{
	return LoadFromAddress(GetEntityAddress(entity), NumberType_Int32);
}

#if !defined HOOKKEEP_TEST_BEFORE
/** Changes nothing: it keeps SourceMod's own hook on, so that ours is never the first (#5181). */
public Action TF2_CalcIsAttackCritical(int client, int weapon, char[] weaponname, bool &result)
{
	return Plugin_Continue;
}
#endif

public MRESReturn HookKeep_Nothing(Address weapon, DHookReturn result)
{
	return MRES_Ignored;
}
