#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <tf2_stocks>

// For x1000-cosmetics-scenes of game/tests/plugin-cost.sh (plugin-cost/cosmetics.sh), on that server only:
// - bots get snapshots like players, so the SetTransmit hooks run for them;
// - eight players have a dispenser, for the hats and titles of buildings.
//
//   pcc_respawn   everybody spawns again, with what they wear now
//   pcc_count     says how much of it is on the map; the line is in the report (scenes.py takes "PCS adds")

#define DISPENSERS 8

int g_iDispenser[DISPENSERS] = { INVALID_ENT_REFERENCE, ... };

public Plugin myinfo = { name = "Titan test: cosmetics", author = "Titan", description = "What the items cost that players wear", version = "1.0.0", url = "https://titan.tf" };

public void OnPluginStart()
{
	RegServerCmd("pcc_respawn", Command_Respawn);
	RegServerCmd("pcc_count", Command_Count);
	CreateTimer(1.0, Timer_Dispensers, _, TIMER_REPEAT);
}

/** Before the bots come: the game looks at it when one joins. */
public void OnConfigsExecuted()
{
	ConVar stress = FindConVar("sv_stressbots");
	if (stress != null)
	{
		stress.Flags &= ~FCVAR_CHEAT;
		stress.IntValue = 1;
	}
}

Action Command_Respawn(int args)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) >= 2)
		{
			TF2_RespawnPlayer(client);
		}
	}
	return Plugin_Handled;
}

Action Command_Count(int args)
{
	int players, all, pets, parts, petHats, buildingHats, texts, effects, trails, wearables, props;
	char class[64], name[64];
	for (int client = 1; client <= MaxClients; client++)
	{
		players += IsClientInGame(client) && IsPlayerAlive(client) ? 1 : 0;
	}
	for (int entity = MaxClients + 1, max = GetMaxEntities(); entity < max; entity++)
	{
		if (!IsValidEdict(entity))
		{
			continue;
		}
		all++;
		GetEntityClassname(entity, class, sizeof(class));
		GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
		pets += StrEqual(name, "tf2_pet") ? 1 : 0;
		parts += StrEqual(name, "tf2_pet_part") ? 1 : 0;
		petHats += StrEqual(name, "tf2_pet_hat") ? 1 : 0;
		buildingHats += StrEqual(name, "titan_building_hat") ? 1 : 0;
		texts += StrEqual(class, "point_worldtext") ? 1 : 0;
		effects += StrEqual(class, "info_particle_system") ? 1 : 0;
		trails += StrEqual(class, "env_spritetrail") ? 1 : 0;
		wearables += strncmp(class, "tf_wearable", 11) == 0 ? 1 : 0;
		props += strncmp(class, "prop_dynamic", 12) == 0 ? 1 : 0;
	}
	ConVar stress = FindConVar("sv_stressbots");
	PrintToServer("PCS adds: %d alive, snapshots for bots %s, %d entities: %d pets with %d parts and %d hats, %d hats on buildings, %d texts, %d particle systems, %d trails, %d wearables, %d props",
		players, stress != null && stress.BoolValue ? "on" : "OFF", all, pets, parts, petHats, buildingHats, texts, effects, trails, wearables, props);
	return Plugin_Handled;
}

Action Timer_Dispensers(Handle timer)
{
	for (int i = 0; i < DISPENSERS; i++)
	{
		int owner = i * MaxClients / DISPENSERS + 1;
		if (EntRefToEntIndex(g_iDispenser[i]) == INVALID_ENT_REFERENCE && IsClientInGame(owner) && IsPlayerAlive(owner)
			&& GetEntityFlags(owner) & FL_ONGROUND)
		{
			g_iDispenser[i] = Dispenser(owner);
		}
	}
	return Plugin_Continue;
}

/** As in pets-hats-test.sp: a dispenser of `owner`, whose hats and title it gets. */
int Dispenser(int owner)
{
	int building = CreateEntityByName("obj_dispenser");
	if (building == -1)
	{
		return INVALID_ENT_REFERENCE;
	}
	float where[3];
	GetClientAbsOrigin(owner, where);
	where[0] += 70.0;
	DispatchKeyValueVector(building, "origin", where);
	DispatchKeyValue(building, "spawnflags", "2"); // cannot be destroyed
	SetEntProp(building, Prop_Send, "m_iHighestUpgradeLevel", 3);
	SetEntProp(building, Prop_Send, "m_bBuilding", 1);
	DispatchSpawn(building);
	SetVariantInt(GetClientTeam(owner));
	AcceptEntityInput(building, "SetTeam");
	ActivateEntity(building);
	SetEntPropEnt(building, Prop_Send, "m_hBuilder", owner);
	return EntIndexToEntRef(building);
}
