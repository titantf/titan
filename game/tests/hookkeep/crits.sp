// A plugin with SourceMod's critical hit forward, as titan-consumables has it, for hookkeep.sh.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <tf2>

public Action TF2_CalcIsAttackCritical(int client, int weapon, char[] weaponname, bool &result)
{
	return Plugin_Continue;
}
