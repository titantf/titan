// Runs the custom taunts of titan-cosmetics on bots, for game/tests/custom-taunts.sh (titantf/titan#1696). Never on a
// live server. The taunts, the shop check and the dance are the plugin's own files; the rest of titan-cosmetics, the
// API and the skins are not here, and the test says who owns a taunt.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/entity>
#include <titan/common/used-lately>
#include <titan/effect-end>
#undef REQUIRE_PLUGIN
#include <titan/store>
#include <titan/tf2loadout>
#define REQUIRE_PLUGIN

#define CT_ITEM_TYPE "Taunt"
#define CT_MAX_TAUNTS 16
#define CT_EFFECT_LEN 64

enum SkinMode { SkinMode_None = 0, SkinMode_BoneMerge, SkinMode_CustomModel, SkinMode_Golden, SkinMode_Ice, SkinMode_Silver, SkinMode_Prop }
SkinMode g_eSkinMode[MAXPLAYERS + 1];
int g_iSkinWearable[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
/** The skin that the player picked: it goes on again after a dance that took it off. */
SkinMode g_ePicked[MAXPLAYERS + 1];
bool g_bAttrib;
Handle g_hSDKEquipWearable;
Handle g_hSDKPlayTauntSceneFromItem;
char g_sClassKeys[10][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer" };
char g_sClassNames[10][] = { "", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };

/** Looks taken of the running taunt_look. */
int g_iLooks;

/** The test says so: the bots own every taunt. */
bool g_bOwned;

/** The Unusual effect of the bots' copies, "" for none. */
char g_sEffect[CT_EFFECT_LEN];
bool g_bHideEffects[MAXPLAYERS + 1];

bool Cosmetics_IsHuman(int client) { return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsClientSourceTV(client); }
void Cosmetics_Reply(int client, const char[] format, any ...)
{
	char buffer[254];
	VFormat(buffer, sizeof(buffer), format, 3);
	LogMessage("Taunt test: told %N: %s", client, buffer);
}
void SkinApply_Remove(int client)
{
	int worn = EntRefToEntIndex(g_iSkinWearable[client]);
	if (worn > MaxClients)
	{
		TF2_RemoveWearable(client, worn);
	}
	g_iSkinWearable[client] = INVALID_ENT_REFERENCE;
	SetVariantString("");
	AcceptEntityInput(client, "SetCustomModel");
	SetEntityRenderFx(client, RENDERFX_NONE);
	g_eSkinMode[client] = SkinMode_None;
}
/** The states of skin_apply.sp, skin_statue.sp and skin_prop.sp, with models that every TF2 server has. */
void SkinApply_Refresh(int client, bool reroll)
{
	SkinApply_Remove(client);
	SkinMode mode = reroll ? SkinMode_None : g_ePicked[client];
	g_eSkinMode[client] = mode;
	if (mode == SkinMode_CustomModel)
	{
		SetVariantString("models/bots/soldier/bot_soldier.mdl");
		AcceptEntityInput(client, "SetCustomModel");
	}
	else if (mode != SkinMode_None)
	{
		SetEntityRenderFx(client, view_as<RenderFx>(6)); // SKIN_RENDERFX_HIDDEN
		if (mode != SkinMode_Prop)
		{
			g_iSkinWearable[client] = EntIndexToEntRef(SkinApply_GiveWearable(client, PrecacheModel("models/bots/scout/bot_scout.mdl", true)));
		}
	}
}
bool SkinApply_ForeignModel(int client)
{
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
	return model[0] != '\0' && g_eSkinMode[client] == SkinMode_None;
}
int SkinApply_GiveWearable(int client, int modelIndex)
{
	int wearable = CreateEntityByName("tf_wearable");
	SetEntProp(wearable, Prop_Send, "m_iItemDefinitionIndex", 30601);
	SetEntProp(wearable, Prop_Send, "m_bInitialized", 1);
	SetEntProp(wearable, Prop_Send, "m_iEntityQuality", 6);
	SetEntProp(wearable, Prop_Send, "m_iEntityLevel", 1);
	DispatchSpawn(wearable);
	SDKCall(g_hSDKEquipWearable, client, wearable);
	SetEntProp(wearable, Prop_Send, "m_bValidatedAttachedEntity", 1);
	SetEntProp(wearable, Prop_Send, "m_nModelIndexOverrides", modelIndex, _, 0);
	return wearable;
}
bool Titan_IsHidden(int client) { return TF2_IsPlayerInCondition(client, TFCond_Cloaked); }
void Titan_MenuTitle(Menu menu, const char[] title) { menu.SetTitle(title); }
void Pose_Menu(int client, int position) { LogMessage("Taunt test: poses %d %d", client, position); }
bool Taunt_Search(int client) { return client == 0; } // no search by name here: the full menu
// No bot has a taunt slot (taunt_slots.sp): `taunt 3` stays TF2's own, and `!taunt` is the full menu.
void TauntSlots_Forget(int client) { LogMessage("Taunt test: slots of %d", client); }
Action TauntSlots_Command(int client, const char[] command, int slot) { return client > 0 && slot >= 0 && command[0] != '\0' ? Plugin_Continue : Plugin_Handled; }
void TauntSlots_Use(int client, int slot) { LogMessage("Taunt test: slot %d of %d", slot, client); }
void TauntSlots_Show(int client) { Taunt_Menu(client, 0); }
void TF2Attrib_SetByName(int client, const char[] name, float value) { LogMessage("Taunt test: %d %s %f", client, name, value); }

void TauntOwned_Reset(int client) { g_eSkinMode[client] = SkinMode_None; }
bool TauntOwned_Known(int client) { return Cosmetics_IsHuman(client); }
bool TauntOwned_Has(int client, int taunt) { return g_bOwned && client > 0 && taunt >= 0; }
void TauntOwned_Effect(int client, int taunt, char[] effect, int maxlen) { strcopy(effect, maxlen, TauntOwned_Has(client, taunt) ? g_sEffect : ""); }
void Effects_SetFlags(int entity) { SetEdictFlags(entity, GetEdictFlags(entity) & ~FL_EDICT_ALWAYS); }
void TauntOwned_Refresh(int client) { LogMessage("Taunt test: reads the taunts of %N again", client); }

#include "titan-cosmetics/taunt_data.sp"
#include "titan-cosmetics/taunt_slots_pure.sp"
#include "titan-cosmetics/custom_taunts_rows.sp"
#include "titan-cosmetics/taunt.sp"
#include "titan-cosmetics/taunt_loadout.sp" // no bot has a TF2 loadout; its effect is also that of an Unusual custom taunt
#include "titan-cosmetics/custom_taunts_viewers.sp"
#include "titan-cosmetics/custom_taunts_dance.sp"
#include "titan-cosmetics/custom_taunts.sp"

public Plugin myinfo = { name = "custom taunts test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

public void OnPluginStart()
{
	GameData conf = new GameData("tf2.titan");
	StartPrepSDKCall(SDKCall_Player);
	PrepSDKCall_SetFromConf(conf, SDKConf_Virtual, "CTFPlayer::EquipWearable");
	PrepSDKCall_AddParameter(SDKType_CBaseEntity, SDKPass_Pointer);
	g_hSDKEquipWearable = EndPrepSDKCall();
	StartPrepSDKCall(SDKCall_Player);
	PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CTFPlayer::PlayTauntSceneFromItem");
	PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
	PrepSDKCall_SetReturnInfo(SDKType_Bool, SDKPass_Plain);
	g_hSDKPlayTauntSceneFromItem = EndPrepSDKCall();
	delete conf;
	Taunt_Init();
	CustomTaunts_Init();
	HookEvent("player_death", Event_Death);
	RegServerCmd("taunt_try", Command_Try);
	RegServerCmd("taunt_stock", Command_Stock);
	RegServerCmd("taunt_own", Command_Own);
	RegServerCmd("taunt_effect", Command_Effect);
	RegServerCmd("taunt_state", Command_State);
	RegServerCmd("taunt_effects", Command_Effects);
	RegServerCmd("taunt_end", Command_End);
	RegServerCmd("taunt_kill", Command_Kill);
	RegServerCmd("taunt_skin", Command_Skin);
	RegServerCmd("taunt_files", Command_Files);
	RegServerCmd("taunt_stand", Command_Stand);
	RegServerCmd("taunt_look", Command_Look);
}

public void OnMapStart()
{
	// As if all of them were danced here lately: only those are ready (#1690).
	for (int i = 0; i < g_iCustomTaunts; i++)
	{
		UsedLately_Mark(g_sCtSlug[i]);
	}
	CustomTaunts_OnMapStart();
	TauntLoadout_OnMapStart();
}
public void OnMapEnd() { Taunt_OnMapEnd(); }
public void OnPluginEnd() { CustomTaunts_StopAll(); }
public void OnClientPutInServer(int client) { CustomTaunts_OnClient(client); }
public void OnClientDisconnect(int client) { CustomTaunts_OnDisconnect(client); }
public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	if (condition == TFCond_Taunting)
	{
		TauntDance_Stop(client, true);
	}
}
public void Event_Death(Event event, const char[] name, bool dontBroadcast)
{
	TauntDance_Stop(GetClientOfUserId(event.GetInt("userid")), false);
}

/** The bot of the class in the command's first argument, on its feet. */
int Bot()
{
	char key[16];
	GetCmdArg(1, key, sizeof(key));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Cosmetics_IsHuman(client) && TF2_GetPlayerClass(client) == TF2_GetClass(key))
		{
			if (!IsPlayerAlive(client))
			{
				TF2_RespawnPlayer(client);
			}
			return client;
		}
	}
	LogMessage("Taunt test: no %s", key);
	return 0;
}

/** taunt_try scout sm_floss: as the player types it. */
public Action Command_Try(int args)
{
	char command[32];
	GetCmdArg(2, command, sizeof(command));
	int client = Bot();
	if (client)
	{
		FakeClientCommandEx(client, command);
	}
	return Plugin_Handled;
}

/** The game's own Kazotsky Kick, to compare with. */
public Action Command_Stock(int args)
{
	int client = Bot();
	if (client)
	{
		Taunt_Execute(client, CT_BASE_TAUNT);
	}
	return Plugin_Handled;
}

public Action Command_Own(int args)
{
	g_bOwned = GetCmdArgInt(1) != 0;
	return Plugin_Handled;
}

/** taunt_effect utaunt_...: the bots' copies are Unusual with this effect; none: they are not. */
public Action Command_Effect(int args)
{
	GetCmdArg(1, g_sEffect, sizeof(g_sEffect));
	return Plugin_Handled;
}

/** taunt_effects scout: the particle entities on the bot, as a client gets them. */
public Action Command_Effects(int args)
{
	int client = Bot(), entity = -1, count = 0;
	char system[CT_EFFECT_LEN];
	while (client && (entity = FindEntityByClassname(entity, "info_particle_system")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Data, "m_pParent") == client && GetEntProp(entity, Prop_Send, "m_bActive"))
		{
			count++;
			ReadStringTable(FindStringTable("ParticleEffectNames"), GetEntProp(entity, Prop_Send, "m_iEffectIndex"), system, sizeof(system));
		}
	}
	LogMessage("Taunt test: effects: %d %s.", count, system);
	return Plugin_Handled;
}

public Action Command_End(int args)
{
	int client = Bot();
	if (client)
	{
		TF2_RemoveCondition(client, TFCond_Taunting);
	}
	return Plugin_Handled;
}

public Action Command_Kill(int args)
{
	int client = Bot();
	if (client)
	{
		ForcePlayerSuicide(client);
	}
	return Plugin_Handled;
}

/** taunt_skin scout 3: puts on the skin of that SkinMode; 0: none. */
public Action Command_Skin(int args)
{
	int client = Bot();
	if (client)
	{
		g_ePicked[client] = view_as<SkinMode>(GetCmdArgInt(2));
		SkinApply_Refresh(client, false);
	}
	return Plugin_Handled;
}

/** taunt_files scout 0: that player's game does not fetch our files. "tv" is SourceTV, a viewer. */
public Action Command_Files(int args)
{
	char key[16];
	GetCmdArg(1, key, sizeof(key));
	int client = StrEqual(key, "tv") ? SourceTv() : Bot();
	if (client)
	{
		TauntViewers_Set(client, GetCmdArgInt(2) != 0);
		TauntDance_CoverAll();
	}
	return Plugin_Handled;
}

int SourceTv()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsClientSourceTV(client))
		{
			return client;
		}
	}
	return 0;
}

/** taunt_stand scout: the stand-in of the dancer, what it plays, and which of the two SourceTV and a bot get. */
public Action Command_Stand(int args)
{
	int client = Bot(), tv = SourceTv(), other = 0;
	if (!client || !tv)
	{
		return Plugin_Handled;
	}
	for (int i = 1; i <= MaxClients && !other; i++)
	{
		other = Cosmetics_IsHuman(i) && i != client ? i : 0;
	}
	int stand = TauntStand_Entity(client);
	if (stand <= MaxClients)
	{
		LogMessage("Taunt test: stand-in: none, SourceTV gets the dancer %d.", Hook_TauntDancer(client, tv) == Plugin_Continue);
		return Plugin_Handled;
	}
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(stand, Prop_Data, "m_ModelName", model, sizeof(model));
	float pos[3], at[3];
	GetClientAbsOrigin(client, pos);
	GetEntPropVector(stand, Prop_Data, "m_vecAbsOrigin", at);
	int hats = 0, hat = -1;
	while ((hat = FindEntityByClassname(hat, "prop_dynamic")) != -1)
	{
		hats += GetEntPropEnt(hat, Prop_Data, "m_pParent") == stand ? 1 : 0;
	}
	LogMessage("Taunt test: stand-in: %s, mesh %d, dances %d, in place %d, SourceTV gets it %d and the dancer %d, a bot gets it %d and the dancer %d; %d hats.",
		model, HasMesh(model), GetEntProp(stand, Prop_Send, "m_nSequence") > 0, GetVectorDistance(pos, at) < 8.0,
		Hook_TauntStand(stand, tv) == Plugin_Continue, Hook_TauntDancer(client, tv) == Plugin_Continue,
		Hook_TauntStand(stand, other) == Plugin_Continue, Hook_TauntDancer(client, other) == Plugin_Continue, hats);
	return Plugin_Handled;
}

/** The game can draw this model: it has a body, and the mesh file beside it is of the same model (#1907). */
bool HasMesh(const char[] model)
{
	char path[PLATFORM_MAX_PATH];
	strcopy(path, sizeof(path), model);
	int parts = ReadInt(path, 232), checksum = ReadInt(path, 8);
	ReplaceString(path, sizeof(path), ".mdl", ".vvd");
	return parts > 0 && checksum == ReadInt(path, 8);
}

int ReadInt(const char[] path, int offset)
{
	int value = -1;
	File file = OpenFile(path, "rb", true);
	if (file != null)
	{
		if (!file.Seek(offset, SEEK_SET) || !file.ReadInt32(value))
		{
			value = -1;
		}
		delete file;
	}
	return value;
}

/** taunt_state scout: what a client is told about the bot. */
public Action Command_State(int args)
{
	int client = Bot();
	if (!client)
	{
		return Plugin_Handled;
	}
	char custom[PLATFORM_MAX_PATH], model[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", custom, sizeof(custom));
	GetEntPropString(client, Prop_Data, "m_ModelName", model, sizeof(model));
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	LogMessage("Taunt test: state: taunting %d, dancing %d, model \"%s\", mesh %d, skin %d, worn %d, body hidden %d, weapon drawn %d.",
		TF2_IsPlayerInCondition(client, TFCond_Taunting), TauntDance_Active(client), custom, HasMesh(model),
		g_eSkinMode[client], EntRefToEntIndex(g_iSkinWearable[client]) > MaxClients, GetEntityRenderFx(client) != RENDERFX_NONE,
		weapon > MaxClients && GetEntityRenderMode(weapon) != RENDER_NONE);
	return Plugin_Handled;
}

/** taunt_look scout name: 24 looks at the bot's hit boxes from the front, one each 0.15 s. */
public Action Command_Look(int args)
{
	int client = Bot();
	if (client)
	{
		char name[16];
		GetCmdArg(2, name, sizeof(name));
		DataPack pack;
		CreateDataTimer(0.15, Timer_Look, pack, TIMER_REPEAT);
		pack.WriteCell(client);
		pack.WriteString(name);
		g_iLooks = 0;
	}
	return Plugin_Handled;
}

#define LOOKS 24
#define LOOK_SIDE 12
#define LOOK_ROWS 23
#define LOOK_STEP 4.0

public Action Timer_Look(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = pack.ReadCell();
	char name[16];
	pack.ReadString(name, sizeof(name));
	float origin[3], angles[3], front[3], right[3], start[3], end[3];
	GetClientAbsOrigin(client, origin);
	GetClientEyeAngles(client, angles);
	angles[0] = 0.0;
	GetAngleVectors(angles, front, right, NULL_VECTOR);
	char line[LOOK_SIDE * 2 + 2];
	for (int row = LOOK_ROWS - 1; row >= 0; row--)
	{
		for (int column = -LOOK_SIDE; column <= LOOK_SIDE; column++)
		{
			for (int axis = 0; axis < 3; axis++)
			{
				float side = origin[axis] + right[axis] * float(column) * LOOK_STEP + (axis == 2 ? float(row) * LOOK_STEP : 0.0);
				start[axis] = side + front[axis] * 100.0;
				end[axis] = side - front[axis] * 100.0;
			}
			Handle trace = TR_ClipRayToEntityEx(start, end, MASK_SHOT | CONTENTS_HITBOX, RayType_EndPoint, client);
			line[column + LOOK_SIDE] = TR_DidHit(trace) ? 'a' + TR_GetHitBoxIndex(trace) : '.';
			delete trace;
		}
		LogMessage("Taunt look: %s %d %s", name, g_iLooks, line);
	}
	if (++g_iLooks >= LOOKS)
	{
		LogMessage("Taunt test: looked at %s.", name);
		return Plugin_Stop;
	}
	return Plugin_Continue;
}
