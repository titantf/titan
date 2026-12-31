// Set Cash 1.2.5: the legacy MvM cash plugin (Tylerst), kept here so every release ships this copy
// (titantf/titan#829). 1.1.0 read m_nCurrency of index 0 (worldspawn) when a player left within
// 0.1 s of spawning; 1.1.1 skips players who are gone.
// 1.2.0 gives and takes the cash through titan-mvm (cash-keep.sp), so it is still there after a lost
// wave (titantf/titan#1327). Without titan-mvm, or for a player not on RED, it is written as before.
// 1.2.1: that same command runs every 10 s and said "No matching clients were found." each time while the
// server was empty, about 350 lines an hour in the log (titantf/titan#1580). It is silent now.
// 1.2.2: what staff do in game goes to the staff log (LogAction), and they get an answer.
// 1.2.3: cash below 0 is set to 0 only after titan-mvm added all it still has to add (TitanMvm_CashComes).
// 1.2.4: the server console's own sm_addcash for a group (@humans) is comcycle's cash over time. It goes into TF2's
// own count through titan-mvm (TitanMvm_CashOverTime), so a rejoin, a refund and the spectators do not take it. A lost
// wave takes back what came in it, like the cash robots drop (titantf/titan#3537).
// 1.2.5: cash below 0 goes to 0 in TF2's own count too. That count kept the debt, so each lost wave, rejoin or refund
// took it from the player again (titantf/titan#4957).
#pragma semicolon 1
#include <sourcemod>

#define PLUGIN_VERSION "1.2.5"

native bool:TitanMvm_GiveCash(client, amount);
native bool:TitanMvm_CashComes(client);
native bool:TitanMvm_CashOverTime(client, amount);


public Plugin:myinfo = 
{
	
	name = "Set Cash",
	
	author = "Tylerst",

	description = "Set target(s) cash for Mann vs Machine mode",

	version = PLUGIN_VERSION,
	
}

public APLRes:AskPluginLoad2(Handle:myself, bool:late, String:error[], err_max)
{
	if(GetEngineVersion() != Engine_TF2)
	{
		Format(error, err_max, "This plugin only works for Team Fortress 2");
		return APLRes_Failure;
	}
	MarkNativeAsOptional("TitanMvm_GiveCash");
	MarkNativeAsOptional("TitanMvm_CashComes");
	MarkNativeAsOptional("TitanMvm_CashOverTime");
	return APLRes_Success;
}

public OnPluginStart()
{
	LoadTranslations("common.phrases");
	CreateConVar("sm_setcash_version", PLUGIN_VERSION, "SetCash", FCVAR_SPONLY|FCVAR_REPLICATED|FCVAR_NOTIFY);
	RegAdminCmd("sm_setcash", Command_SetCash, ADMFLAG_GENERIC, "Set target(s) cash for Mann vs Machine mode, Usage: sm_setcash \"target\" \"amount\"");
	RegAdminCmd("sm_addcash", Command_AddCash, ADMFLAG_GENERIC, "Add to target(s) cash for Mann vs Machine mode, Usage: sm_addcash \"target\" \"amount\"");
	RegAdminCmd("sm_removecash", Command_RemoveCash, ADMFLAG_GENERIC, "Take from target(s) cash for Mann vs Machine mode, Usage: sm_removecash \"target\" \"amount\"");

	HookEvent("player_spawn", Event_PlayerSpawn);
}


public Event_PlayerSpawn(Handle:event, const String:name[], bool:dontBroadcast)
{
	new client = GetClientOfUserId(GetEventInt(event, "userid"));
	if(client <= 0) return;
	CreateTimer(0.1, Timer_CheckCash, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action:Timer_CheckCash(Handle:timer, any:userid)
{
	new client = GetClientOfUserId(userid);
	// Titan (#829): the player may have left in the 0.1 s; index 0 is worldspawn.
	if(client <= 0 || !IsClientInGame(client)) return Plugin_Stop;
	if(GetCash(client) >= 0) return Plugin_Stop;
	// titan-mvm adds to it in a moment: look again after that. Who left RED spawns again first.
	if(CashComes(client))
	{
		if(GetClientTeam(client) == 2) CreateTimer(0.5, Timer_CheckCash, userid, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Stop;
	}
	// Out of TF2's own count too: else each lost wave, rejoin or refund takes it again (titantf/titan#4957).
	AddOverTime(client, -GetCash(client));
	return Plugin_Stop;
}


public Action:Command_SetCash(client, args)
{
	if(args != 2)
	{
		ReplyToCommand(client, "Usage: sm_setcash \"target\" \"amount\"");
		return Plugin_Handled;
	}

	new String:strTarget[MAX_TARGET_LENGTH], String:strCash[32], iCash, String:target_name[MAX_TARGET_LENGTH],target_list[MAXPLAYERS], target_count, bool:tn_is_ml;
	GetCmdArg(1, strTarget, sizeof(strTarget));
	if((target_count = ProcessTargetString(strTarget, client, target_list, MAXPLAYERS, COMMAND_FILTER_NO_BOTS, target_name, sizeof(target_name), tn_is_ml)) <= 0)
	{
		ReplyToTargetError(client, target_count);
		return Plugin_Handled;
	}

	GetCmdArg(2, strCash, sizeof(strCash));
	iCash = StringToInt(strCash);

	for(new i = 0; i < target_count; i++)
	{
		GiveCash(target_list[i], (iCash < 0 ? 0 : iCash) - GetCash(target_list[i]));
		if(client > 0) LogAction(client, target_list[i], "\"%L\" set the cash of \"%L\" to %d", client, target_list[i], iCash < 0 ? 0 : iCash);
	}
	if(client > 0) ReplyToCommand(client, "Cash set to %d. Players: %d.", iCash < 0 ? 0 : iCash, target_count);
	return Plugin_Handled;
}

public Action:Command_AddCash(client, args)
{
	if(args != 2)
	{
		ReplyToCommand(client, "Usage: sm_addcash \"target\" \"amount\"");
		return Plugin_Handled;
	}

	new String:strTarget[MAX_TARGET_LENGTH], String:strCash[32], iCash, String:target_name[MAX_TARGET_LENGTH],target_list[MAXPLAYERS], target_count, bool:tn_is_ml;
	GetCmdArg(1, strTarget, sizeof(strTarget));
	if((target_count = ProcessTargetString(strTarget, client, target_list, MAXPLAYERS, COMMAND_FILTER_NO_BOTS, target_name, sizeof(target_name), tn_is_ml)) <= 0)
	{
		// comcycle's cash over time on an empty server is not an error (#1580).
		if(client == 0 && target_count == COMMAND_TARGET_EMPTY_FILTER && StrEqual(strTarget, "@humans")) return Plugin_Handled;
		ReplyToTargetError(client, target_count);
		return Plugin_Handled;
	}

	GetCmdArg(2, strCash, sizeof(strCash));
	iCash = StringToInt(strCash);

	for(new i = 0; i < target_count; i++)
	{
		if(client == 0 && strTarget[0] == '@') AddOverTime(target_list[i], iCash);
		else GiveCash(target_list[i], iCash);
		if(client > 0) LogAction(client, target_list[i], "\"%L\" gave %d cash to \"%L\"", client, iCash, target_list[i]);
	}
	if(client > 0) ReplyToCommand(client, "Cash added: %d. Players: %d.", iCash, target_count);
	return Plugin_Handled;
}

public Action:Command_RemoveCash(client, args)
{
	if(args != 2)
	{
		ReplyToCommand(client, "Usage: sm_removecash \"target\" \"amount\"");
		return Plugin_Handled;
	}

	new String:strTarget[MAX_TARGET_LENGTH], String:strCash[32], iCash, String:target_name[MAX_TARGET_LENGTH],target_list[MAXPLAYERS], target_count, bool:tn_is_ml;
	GetCmdArg(1, strTarget, sizeof(strTarget));
	if((target_count = ProcessTargetString(strTarget, client, target_list, MAXPLAYERS, COMMAND_FILTER_NO_BOTS, target_name, sizeof(target_name), tn_is_ml)) <= 0)
	{
		ReplyToTargetError(client, target_count);
		return Plugin_Handled;
	}

	GetCmdArg(2, strCash, sizeof(strCash));
	iCash = StringToInt(strCash);

	for(new i = 0; i < target_count; i++)
	{
		GiveCash(target_list[i], -iCash);
		if(client > 0) LogAction(client, target_list[i], "\"%L\" took %d cash from \"%L\"", client, iCash, target_list[i]);
	}
	if(client > 0) ReplyToCommand(client, "Cash removed: %d. Players: %d.", iCash, target_count);
	return Plugin_Handled;
}


// Titan (#1327): through titan-mvm the cash stays after a lost wave.
stock GiveCash(client, iAmount)
{
	if(GetFeatureStatus(FeatureType_Native, "TitanMvm_GiveCash") == FeatureStatus_Available && TitanMvm_GiveCash(client, iAmount)) return;
	SetCash(client, GetCash(client)+iAmount);
}

// Titan (#3537): through titan-mvm the cash is in TF2's own count, which TF2 sets again at a rejoin or a refund.
stock AddOverTime(client, iAmount)
{
	if(GetFeatureStatus(FeatureType_Native, "TitanMvm_CashOverTime") == FeatureStatus_Available && TitanMvm_CashOverTime(client, iAmount)) return;
	SetCash(client, GetCash(client)+iAmount);
}

// titan-mvm has cash for this player that is not in their count yet. False without titan-mvm.
stock bool:CashComes(client)
{
	return GetFeatureStatus(FeatureType_Native, "TitanMvm_CashComes") == FeatureStatus_Available && TitanMvm_CashComes(client);
}

stock SetCash(client, iAmount)
{
	// Never below 0, but a count that is below 0 until titan-mvm adds the rest stays so (as Cash_Add in titan-mvm).
	if(iAmount < 0 && !(GetCash(client) < 0 && CashComes(client))) iAmount = 0;
	SetEntProp(client, Prop_Send, "m_nCurrency", iAmount);
}

stock GetCash(client)
{
	return GetEntProp(client, Prop_Send, "m_nCurrency");
}