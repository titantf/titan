// titan-cosmetics: custom taunts (titantf/titan#1696), dances made by the
// community and sold in the shop as "Taunt" items. A player types the taunt's
// command (`!floss`) or picks it in `!taunt`. The rows are in
// custom_taunts_rows.sp, the look of the dance in custom_taunts_dance.sp.
//
// A player must own the item from the moment the shop sells it. Until then
// everyone can play the taunt, so there is no switch to set on the servers.
// `!floss` without the item only says that they don't own it; `!taunt floss` and a
// pick in `!taunt` open its shop page (#1972).
//
// The models are not in git: game/server/setup-taunts.sh puts them on the server and players get them from the FastDL.
// Whoever can't be shown dancing, as a file is missing here or in their own game, does TF2's Kazotsky Kick instead
// (#1907). One log line per played, plain and refused taunt, with the player and the reason.
#include <titan/common/used-lately>
/** Seconds after a map start until the status line: the shop list has loaded by then. */
#define CT_STATUS_DELAY 30.0
/** Start of a custom taunt's entry in the !taunt menu, before its row. */
#define CT_MENU_PREFIX "ct_"
#define CT_MENU_PREFIX_LEN 3

/** The classes whose model is ready here, as in g_iCtClasses. */
static int s_iReady[CT_MAX];
/** The shop sold it at least once since the plugin started: owning it is needed from then on. */
static bool s_bSold[CT_MAX]; static bool s_bSent[CT_MAX]; // sent: this map's download list has its models (#1690)

void CustomTaunts_Init()
{
	CustomTaunts_ReadRows();
	TauntDance_Init();
	RegConsoleCmd("sm_floss", Command_CustomTaunt, "Scout: dance the Floss (a shop item)");
	RegConsoleCmd("sm_moonwalk", Command_CustomTaunt, "Scout or Spy: dance the Moonwalk (a shop item)");
	RegConsoleCmd("sm_guitar", Command_CustomTaunt, "Sniper or Demoman: dance the Air Guitar (a shop item)");
	RegConsoleCmd("sm_drums", Command_CustomTaunt, "Pyro: dance the Air Drums (a shop item)");
	RegConsoleCmd("sm_jacks", Command_CustomTaunt, "Soldier or Medic: dance the Jumping Jacks (a shop item)");
	RegConsoleCmd("sm_burpees", Command_CustomTaunt, "Heavy: dance the Burpees (a shop item)");
	RegConsoleCmd("sm_charleston", Command_CustomTaunt, "Demoman or Engineer: dance the Charleston (a shop item)");
	RegConsoleCmd("sm_bodyroll", Command_CustomTaunt, "Spy: dance the Body Roll (a shop item)");
	RegConsoleCmd("sm_armpump", Command_CustomTaunt, "Heavy: dance the Arm Pump (a shop item)");
	RegConsoleCmd("sm_disco", Command_CustomTaunt, "Pyro: dance the Disco Reach (a shop item)");
	RegConsoleCmd("sm_twostep", Command_CustomTaunt, "Engineer or Medic: dance the Two-Step (a shop item)");
	RegConsoleCmd("sm_dab", Command_CustomTaunt, "Sniper or Pyro: dance the Dab (a shop item)");
	RegConsoleCmd("sm_ninjarun", Command_CustomTaunt, "Scout: dance the Ninja Run (a shop item)");
	RegConsoleCmd("sm_fistpump", Command_CustomTaunt, "Soldier: dance the Fist Pump (a shop item)");
	UsedLately_Load("taunts");
	char command[CT_SLUG_LEN + 4];
	for (int i = 0; i < g_iCustomTaunts; i++)
	{
		FormatEx(command, sizeof(command), "sm_%s", g_sCtSlug[i]);
		AddCommandListener(Command_InterceptTaunt, command);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		TauntOwned_Reset(client);
		if (IsClientInGame(client))
		{
			TauntViewers_Ask(client);
		}
	}
}

void CustomTaunts_OnClient(int client)
{
	TauntViewers_Ask(client);
}

void CustomTaunts_OnMapStart()
{
	for (int i = 0; i < g_iCustomTaunts; i++)
	{
		s_iReady[i] = 0;
		s_bSent[i] = UsedLately(g_sCtSlug[i], 24);
		for (int class = 1; class < sizeof(g_sClassKeys); class++)
		{
			if (CustomTaunts_ForClass(i, view_as<TFClassType>(class)) && CustomTaunts_Load(i, view_as<TFClassType>(class)))
			{
				s_iReady[i] |= 1 << class;
			}
		}
	}
	CreateTimer(CT_STATUS_DELAY, Timer_CustomTauntStatus, _, TIMER_FLAG_NO_MAPCHANGE);
}

/**
 * The class's model of the taunt is on this server. Only one danced here lately is offered to the players and ready to
 * use (#1690): the 57 files of all of them held up every first join. Another one is ready from the map after its first try.
 */
static bool CustomTaunts_Load(int taunt, TFClassType class)
{
	char model[PLATFORM_MAX_PATH];
	CustomTaunts_Model(taunt, class, model, sizeof(model));
	return CustomTaunts_Files(model, false)
		&& (!s_bSent[taunt] || (PrecacheModel(model, true) > 0 && CustomTaunts_Files(model, true)));
}

/** All files of the model are on this server; `send` puts them in the downloads table. */
static bool CustomTaunts_Files(const char[] model, bool send)
{
	static const char parts[][] = { ".mdl", ".vvd", ".dx90.vtx" };
	char path[PLATFORM_MAX_PATH];
	for (int i = 0; i < sizeof(parts); i++)
	{
		strcopy(path, sizeof(path), model);
		ReplaceString(path, sizeof(path), parts[0], parts[i]);
		if (!FileExists(path, true))
		{
			return false;
		}
		if (send)
		{
			AddFileToDownloadsTable(path);
		}
	}
	return true;
}

/** One line for the server log: what every class of it can play, and what can be bought. */
public Action Timer_CustomTauntStatus(Handle timer)
{
	int ready = 0;
	int sold = 0;
	int sent = 0;
	int price;
	char itemRef[32];
	for (int i = 0; i < g_iCustomTaunts; i++)
	{
		ready += s_iReady[i] == g_iCtClasses[i] ? 1 : 0;
		sent += s_bSent[i] ? 1 : 0;
		sold += CustomTaunts_FindItem(i, itemRef, sizeof(itemRef), price) ? 1 : 0;
	}
	LogMessage("custom taunts: %d of %d ready, %d in the shop, %d in the download list", ready, g_iCustomTaunts, sold, sent);
	return Plugin_Stop;
}

void CustomTaunts_OnDisconnect(int client)
{
	TauntDance_Forget(client);
	TauntLoadout_Remove(client);
	TauntViewers_Forget(client);
	TauntOwned_Reset(client);
	TauntSlots_Forget(client);
}

/** The plugin stops: nobody keeps a taunt's model. */
void CustomTaunts_StopAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			TauntDance_End(client);
		}
	}
}

public Action Command_CustomTaunt(int client, int args)
{
	char command[CT_SLUG_LEN + 4];
	GetCmdArg(0, command, sizeof(command));
	int taunt = CustomTaunts_BySlug(command[StrContains(command, "sm_", false) == 0 ? 3 : 0]);
	if (taunt != -1 && Cosmetics_IsHuman(client))
	{
		CustomTaunts_Try(client, taunt);
	}
	return Plugin_Handled;
}

/** This server has the taunt for the class: !taunt lists it. */
bool CustomTaunts_Offered(int taunt, TFClassType class)
{
	return (s_iReady[taunt] & (1 << view_as<int>(class))) != 0;
}

/** The taunts of the player's class, at the top of !taunt. */
void CustomTaunts_AddToMenu(Menu menu, TFClassType class)
{
	char info[12], label[CT_NAME_LEN + 16];
	for (int i = 0; i < g_iCustomTaunts; i++)
	{
		if (CustomTaunts_Offered(i, class))
		{
			FormatEx(info, sizeof(info), CT_MENU_PREFIX ... "%d", i);
			FormatEx(label, sizeof(label), "%s (titan.tf)", g_sCtName[i]);
			menu.AddItem(info, label);
		}
	}
}

/** A pick in !taunt; false when it is not a custom taunt. */
bool CustomTaunts_OnMenu(int client, const char[] info)
{
	if (StrContains(info, CT_MENU_PREFIX) != 0)
	{
		return false;
	}
	int taunt = StringToInt(info[CT_MENU_PREFIX_LEN]);
	if (taunt >= 0 && taunt < g_iCustomTaunts && !CustomTaunts_OpenShop(client, taunt))
	{
		CustomTaunts_Try(client, taunt);
	}
	return true;
}

/** Opens the taunt's shop page for a player who has to buy it first; false when there is nothing to buy. */
bool CustomTaunts_OpenShop(int client, int taunt)
{
	char itemRef[32];
	int price;
	if (!TauntOwned_Known(client) || TauntOwned_Has(client, taunt)
		|| !CustomTaunts_FindItem(taunt, itemRef, sizeof(itemRef), price)
		|| GetFeatureStatus(FeatureType_Native, "TitanStore_InspectItem") != FeatureStatus_Available
		|| !TitanStore_InspectItem(client, itemRef))
	{
		return false;
	}
	LogMessage("custom taunts: shop page: \"%L\" %s", client, g_sCtSlug[taunt]);
	TauntOwned_Refresh(client);
	return true;
}

/** "the Scout or the Spy": who can dance it. */
static void CustomTaunts_ClassNames(int taunt, char[] names, int maxlen)
{
	names[0] = '\0';
	for (int class = 1; class < sizeof(g_sClassNames); class++)
	{
		if (CustomTaunts_ForClass(taunt, view_as<TFClassType>(class)))
		{
			Format(names, maxlen, "%s%sthe %s", names, names[0] != '\0' ? " or " : "", g_sClassNames[class]);
		}
	}
}

/** Dances it. False when it did not start; the player was told why. */
bool CustomTaunts_Try(int client, int taunt)
{
	if (!IsPlayerAlive(client))
	{
		Cosmetics_Reply(client, "You must be alive to taunt.");
		return false;
	}
	if (TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		Cosmetics_Reply(client, "You are already taunting.");
		return false;
	}
	TFClassType class = TF2_GetPlayerClass(client);
	if (!CustomTaunts_ForClass(taunt, class))
	{
		char names[128];
		CustomTaunts_ClassNames(taunt, names, sizeof(names));
		Cosmetics_Reply(client, "The %s taunt is for %s.", g_sCtName[taunt], names);
		CustomTaunts_LogRefused(client, taunt, "other class");
		return false;
	}
	bool free;
	if (!CustomTaunts_MayUse(client, taunt, free))
	{
		return false;
	}
	if (Titan_IsHidden(client) || SkinApply_ForeignModel(client))
	{
		Cosmetics_Reply(client, "You can't dance the %s while you look like someone else or are invisible.", g_sCtName[taunt]);
		CustomTaunts_LogRefused(client, taunt, "hidden or another model");
		return false;
	}
	if (!CustomTaunts_Offered(taunt, class))
	{
		Cosmetics_Reply(client, "The %s taunt is not on this server yet, so you do the Kazotsky Kick.", g_sCtName[taunt]);
		Taunt_Execute(client, CT_BASE_TAUNT);
		CustomTaunts_LogPlain(client, taunt, "no model on this server");
		return true;
	}
	if (!TauntViewers_Has(client))
	{
		Cosmetics_Reply(client, "Your game does not download files from servers, so you do the Kazotsky Kick. To dance the %s, choose \"Allow all custom files\" in TF2's multiplayer options and join again.", g_sCtName[taunt]);
		Taunt_Execute(client, CT_BASE_TAUNT);
		CustomTaunts_LogPlain(client, taunt, "their game does not fetch our files");
		return true;
	}
	UsedLately_Mark(g_sCtSlug[taunt]);
	if (!s_bSent[taunt])
	{
		Cosmetics_Reply(client, "Nobody danced the %s here lately, so the others don't have it yet. You do the Kazotsky Kick now and can dance it from the next map on.", g_sCtName[taunt]);
		Taunt_Execute(client, CT_BASE_TAUNT);
		CustomTaunts_LogPlain(client, taunt, "in the download list from the next map on");
		return true;
	}
	char model[PLATFORM_MAX_PATH];
	CustomTaunts_Model(taunt, class, model, sizeof(model));
	TauntDanceResult result = TauntDance_Start(client, model);
	if (result == TauntDance_No)
	{
		Cosmetics_Reply(client, "That taunt can't start right now.");
		CustomTaunts_LogRefused(client, taunt, "the game said no");
		return false;
	}
	if (result == TauntDance_Plain)
	{
		Cosmetics_Reply(client, "The %s can't show right now, so you do the Kazotsky Kick.", g_sCtName[taunt]);
		CustomTaunts_LogPlain(client, taunt, "the model or a stand-in could not be put on");
		return true;
	}
	char effect[CT_EFFECT_LEN], unusual[CT_EFFECT_LEN + 24];
	TauntOwned_Effect(client, taunt, effect, sizeof(effect));
	if (effect[0] != '\0')
	{
		TauntLoadout_Effect(client, effect);
		FormatEx(unusual, sizeof(unusual), ", Unusual effect %s", effect);
	}
	LogMessage("custom taunts: played: \"%L\" %s (%s%s)", client, g_sCtSlug[taunt], free ? "not in the shop yet" : "owned", unusual);
	if (!free)
	{
		// A trade of one copy for another keeps the number of taunts: the next dance has the new copy's effect.
		TauntOwned_Refresh(client);
	}
	return true;
}

/** Owns it, or the shop does not sell it yet (`free`). */
static bool CustomTaunts_MayUse(int client, int taunt, bool &free)
{
	char itemRef[32];
	int price;
	bool inShop = CustomTaunts_FindItem(taunt, itemRef, sizeof(itemRef), price);
	free = !inShop && !s_bSold[taunt];
	if (free || (TauntOwned_Known(client) && TauntOwned_Has(client, taunt)))
	{
		return true;
	}
	if (!TauntOwned_Known(client))
	{
		Cosmetics_Reply(client, "Your taunts are still loading. Try again in a moment.");
		CustomTaunts_LogRefused(client, taunt, "items not loaded");
	}
	else
	{
		Cosmetics_Reply(client, "You don't own the %s taunt.", g_sCtName[taunt]);
		CustomTaunts_LogRefused(client, taunt, "not owned");
	}
	TauntOwned_Refresh(client);
	return false;
}

/** The shop sells it now: the item's id and its price in cents. */
static bool CustomTaunts_FindItem(int taunt, char[] itemRef, int maxlen, int &price)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanStore_FindItem") != FeatureStatus_Available
		|| !TitanStore_FindItem(CT_ITEM_TYPE, g_sCtSlug[taunt], itemRef, maxlen, price))
	{
		return false;
	}
	s_bSold[taunt] = true;
	return true;
}

/** They do the game's own taunt in place of ours. */
static void CustomTaunts_LogPlain(int client, int taunt, const char[] reason)
{
	LogMessage("custom taunts: plain: \"%L\" %s (%s)", client, g_sCtSlug[taunt], reason);
}

static void CustomTaunts_LogRefused(int client, int taunt, const char[] reason)
{
	LogMessage("custom taunts: refused: \"%L\" %s (%s)", client, g_sCtSlug[taunt], reason);
}
