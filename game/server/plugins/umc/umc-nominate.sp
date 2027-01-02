/* * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * *
 *                               Ultimate Mapchooser - Nominations                               *
 * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * */
/*************************************************************************
*************************************************************************
This plugin is free software: you can redistribute 
it and/or modify it under the terms of the GNU General Public License as
published by the Free Software Foundation, either version 3 of the License, or
later version. 

This plugin is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this plugin.  If not, see <http://www.gnu.org/licenses/>.
*************************************************************************
*************************************************************************/
#pragma semicolon 1

#include <sourcemod>
#include <profiler>
#include <umc-core>
#include <umc_utils>
#include <umc_season>
#include <umc_search>
#include <umc_groups>

//Plugin Information
public Plugin:myinfo =
{
	name        = "[UMC] Nominations",
	author      = "Steell, Powerlord, Mr.Silence, AdRiAnIlloO",
	description = "Extends Ultimate Mapchooser to allow players to nominate maps",
	version     = PL_VERSION,
	url         = "http://forums.alliedmods.net/showthread.php?t=134190"
};

////----CONVARS-----/////
new Handle:cvar_filename        = INVALID_HANDLE;
new Handle:cvar_nominate        = INVALID_HANDLE;
new Handle:cvar_nominate_tiered = INVALID_HANDLE;
new Handle:cvar_mem_map         = INVALID_HANDLE;
new Handle:cvar_mem_group       = INVALID_HANDLE;
new Handle:cvar_sort            = INVALID_HANDLE;
new Handle:cvar_flags           = INVALID_HANDLE;
new Handle:cvar_nominate_time   = INVALID_HANDLE;
////----/CONVARS-----/////

//Mapcycle
new Handle:map_kv = INVALID_HANDLE;
new Handle:umc_mapcycle = INVALID_HANDLE;

//Memory queues. Used to store the previously played maps.
new Handle:vote_mem_arr    = INVALID_HANDLE;
new Handle:vote_catmem_arr = INVALID_HANDLE;

new Handle:nom_menu_groups[MAXPLAYERS+1]    = { INVALID_HANDLE, ... };
new Handle:nom_menu_nomgroups[MAXPLAYERS+1] = { INVALID_HANDLE, ... };
//EACH INDEX OF THE ABOVE TWO ARRAYS CORRESPONDS TO A NOMINATION MENU FOR A PARTICULAR CLIENT.

//titan (#7083): the menu of maps that those two belong to. A new one is built before the client's old one ends.
new Handle:nom_menu_maps[MAXPLAYERS+1] = { INVALID_HANDLE, ... };

//Has a vote neem completed?
new bool:vote_completed;

//Can we nominate?
new bool:can_nominate;

//TODO: Add cvar for enable/disable exclusion from prev. maps.
//      Possible bug: nomination menu doesn't want to display twice for a client in a map.
//      Alphabetize based off of display, not actual map name.
//
//      New map option called "nomination_group" that sets the "real" map group to be used when
//      the map is nominated for a vote. Useful for tiered nomination menu.

//************************************************************************************************//
//                                        SOURCEMOD EVENTS                                        //
//************************************************************************************************//

//Called when the plugin is finished loading.
public OnPluginStart()
{
	cvar_flags = CreateConVar(
		"sm_umc_nominate_defaultflags",
		"",
		"Flags necessary for a player to nominate a map, if flags are not specified by a map in the mapcycle. If empty, all players can nominate."
	);

	cvar_sort = CreateConVar(
		"sm_umc_nominate_sorted",
		"0",
		"Determines the order of maps in the nomination menu.\n 0 - Same as mapcycle,\n 1 - Alphabetical",
		0, true, 0.0, true, 1.0
	);

	cvar_nominate_tiered = CreateConVar(
		"sm_umc_nominate_tiermenu",
		"0",
		"Organizes the nomination menu so that users select a group first, then a map.",
		0, true, 0.0, true, 1.0
	);

	cvar_nominate = CreateConVar(
		"sm_umc_nominate_enabled",
		"1",
		"Specifies whether players have the ability to nominate maps for votes.",
		0, true, 0.0, true, 1.0
	);

	cvar_filename = CreateConVar(
		"sm_umc_nominate_cyclefile",
		"umc_mapcycle.txt",
		"File to use for Ultimate Mapchooser's map rotation."
	);

	cvar_mem_group = CreateConVar(
		"sm_umc_nominate_groupexclude",
		"0",
		"Specifies how many past map groups to exclude from nominations.",
		0, true, 0.0
	);

	cvar_mem_map = CreateConVar(
		"sm_umc_nominate_mapexclude",
		"4",
		"Specifies how many past maps to exclude from nominations. 1 = Current Map Only",
		0, true, 0.0
	);

	cvar_nominate_time = CreateConVar(
		"sm_umc_nominate_duration",
		"20",
		"Specifies how long the nomination menu should remain open for. Minimum is 10 seconds!",
		0, true, 10.0
	);

	//Create the config if it doesn't exist, and then execute it.
	AutoExecConfig(true, "umc-nominate");

	//Reg the nominate console cmd
	RegConsoleCmd("sm_nominate", Command_Nominate, "Pick a map for the next map vote");

	//Make listeners for player chat. Needed to recognize chat commands ("rtv", etc.)
	AddCommandListener(OnPlayerChat, "say");
	AddCommandListener(OnPlayerChat, "say2"); //Insurgency Only
	AddCommandListener(OnPlayerChat, "say_team");

	//Initialize our memory arrays
	new numCells = ByteCountToCells(MAP_LENGTH);
	vote_mem_arr    = CreateArray(numCells);
	vote_catmem_arr = CreateArray(numCells);

	//Load the translations file
	LoadTranslations("ultimate-mapchooser.phrases");
}

//************************************************************************************************//
//                                           GAME EVENTS                                          //
//************************************************************************************************//

//Called after all config files were executed.
public OnConfigsExecuted()
{
	can_nominate = ReloadMapcycle();
	vote_completed = false;

	for (new i = 0; i < sizeof(nom_menu_maps); i++)
	{
		CloseMenuRows(i, nom_menu_maps[i]);
	}

	//Grab the name of the current map.
	decl String:mapName[MAP_LENGTH];
	UMC_CurrentMap(mapName, sizeof(mapName));

	decl String:groupName[MAP_LENGTH];
	UMC_GetCurrentMapGroup(groupName, sizeof(groupName));

	if (can_nominate && StrEqual(groupName, INVALID_GROUP, false))
	{
		KvFindGroupOfMap(umc_mapcycle, mapName, groupName, sizeof(groupName));
	}

	//Add the map to all the memory queues.
	new mapmem = GetConVarInt(cvar_mem_map);
	new catmem = GetConVarInt(cvar_mem_group);
	AddToMemoryArray(mapName, vote_mem_arr, mapmem);
	AddToMemoryArray(groupName, vote_catmem_arr, (mapmem > catmem) ? mapmem : catmem);

	if (can_nominate)
	{
		RemovePreviousMapsFromCycle();
	}
}

//Called when a player types in chat.
//Required to handle user commands.
public Action:OnPlayerChat(client, const String:command[], argc)
{
	//Return immediately if nothing was typed.
	if (argc == 0)
	{
		return Plugin_Continue;
	}

	if (!GetConVarBool(cvar_nominate))
	{
		return Plugin_Continue;
	}

	//Get what was typed.
	decl String:text[80];
	GetCmdArg(1, text, sizeof(text));
	TrimString(text);
	decl String:arg[MAP_LENGTH];
	new next = BreakString(text, arg, sizeof(arg));

	if (StrEqual(arg, "nominate", false))
	{
		if (vote_completed || !can_nominate)
		{
			PrintToChat(client, "[UMC] %t", "No Nominate Nextmap");
		}
		else //Otherwise, let them nominate.
		{
			if (next != -1)
			{
				BreakString(text[next], arg, sizeof(arg));
				UMC_DropChristmas(umc_mapcycle, map_kv, false); //titan (#6997): the season may have ended on this map

				//Get the selected map.
				decl String:groupName[MAP_LENGTH], String:nomGroup[MAP_LENGTH];

				if (!KvFindGroupOfMap(map_kv, arg, groupName, sizeof(groupName)))
				{
					SearchMap(client, arg, true); //titan (#7047)
				}
				else
				{
					KvRewind(map_kv);

					KvJumpToKey(map_kv, groupName);

					decl String:adminFlags[64];
					GetConVarString(cvar_flags, adminFlags, sizeof(adminFlags));

					KvGetString(map_kv, NOMINATE_ADMINFLAG_KEY, adminFlags, sizeof(adminFlags), adminFlags);

					KvJumpToKey(map_kv, arg);

					KvGetSectionName(map_kv, arg, sizeof(arg));

					KvGetString(map_kv, NOMINATE_ADMINFLAG_KEY, adminFlags, sizeof(adminFlags), adminFlags);

					KvGetString(map_kv, "nominate_group", nomGroup, sizeof(nomGroup), groupName);

					KvGoBack(map_kv);
					KvGoBack(map_kv);

					new clientFlags = GetUserFlagBits(client);

					//Check if admin flag set
					if (adminFlags[0] != '\0' && !(clientFlags & ReadFlagString(adminFlags)))
					{
						//TODO: Change to translation phrase
						PrintToChat(client, "[UMC] Could not find map \"%s\"", arg);
					}
					else
					{
						//Nominate it.
						NominateMap(client, arg, groupName, nomGroup);
					}
				}
			}
			else if (!DisplayNominationMenu(client))
			{
				PrintToChat(client, "[UMC] %t", "No Nominate Nextmap");
			}
		}
	}

	return Plugin_Continue;
}

//************************************************************************************************//
//                                              SETUP                                             //
//************************************************************************************************//

//Parses the mapcycle file and returns a KV handle representing the mapcycle.
Handle:GetMapcycle()
{
	//Grab the file name from the cvar.
	decl String:filename[PLATFORM_MAX_PATH];
	GetConVarString(cvar_filename, filename, sizeof(filename));

	//Get the kv handle from the file.
	new Handle:result = GetKvFromFile(filename, "umc_rotation");

	//Log an error and return empty handle if the mapcycle file failed to parse.
	if (result == INVALID_HANDLE)
	{
		LogError("SETUP: Mapcycle failed to load!");
		return INVALID_HANDLE;
	}

	//Success!
	return result;
}

//Reloads the mapcycle. Returns true on success, false on failure.
bool:ReloadMapcycle()
{
	if (umc_mapcycle != INVALID_HANDLE)
	{
		CloseHandle(umc_mapcycle);
		umc_mapcycle = INVALID_HANDLE;
	}
	if (map_kv != INVALID_HANDLE)
	{
		CloseHandle(map_kv);
		map_kv = INVALID_HANDLE;
	}
	umc_mapcycle = GetMapcycle();
	UMC_DropChristmas(umc_mapcycle, INVALID_HANDLE, true); //titan (#6997)

	return umc_mapcycle != INVALID_HANDLE;
}

RemovePreviousMapsFromCycle()
{
	map_kv = CreateKeyValues("umc_rotation");
	KvCopySubkeys(umc_mapcycle, map_kv);
	FilterMapcycleFromArrays(map_kv, vote_mem_arr, vote_catmem_arr, GetConVarInt(cvar_mem_group));
}

//************************************************************************************************//
//                                            COMMANDS                                            //
//************************************************************************************************//

//sm_nominate
public Action:Command_Nominate(client, args)
{
	//titan: the server console can't nominate, its flags and its menu are an error.
	if (client == 0)
	{
		ReplyToCommand(client, "[UMC] This command is for players in the game.");
		return Plugin_Handled;
	}

	if (!GetConVarBool(cvar_nominate) || vote_completed || !can_nominate)
	{
		ReplyToCommand(client, "[UMC] %t", "No Nominate Nextmap");
	}
	else //Otherwise, let them nominate.
	{
		if (args > 0)
		{
			//Get what was typed.
			decl String:arg[MAP_LENGTH];
			GetCmdArg(1, arg, sizeof(arg));
			TrimString(arg);
			UMC_DropChristmas(umc_mapcycle, map_kv, false); //titan (#6997): the season may have ended on this map

			//Get the selected map.
			decl String:groupName[MAP_LENGTH], String:nomGroup[MAP_LENGTH];

			if (!KvFindGroupOfMap(map_kv, arg, groupName, sizeof(groupName)))
			{
				SearchMap(client, arg, false); //titan (#7047)
			}
			else
			{
				KvRewind(map_kv);

				KvJumpToKey(map_kv, groupName);

				decl String:adminFlags[64];
				GetConVarString(cvar_flags, adminFlags, sizeof(adminFlags));

				KvGetString(map_kv, NOMINATE_ADMINFLAG_KEY, adminFlags, sizeof(adminFlags), adminFlags);

				KvJumpToKey(map_kv, arg);

				KvGetSectionName(map_kv, arg, sizeof(arg));

				KvGetString(map_kv, NOMINATE_ADMINFLAG_KEY, adminFlags, sizeof(adminFlags), adminFlags);

				KvGetString(map_kv, "nominate_group", nomGroup, sizeof(nomGroup), groupName);

				KvGoBack(map_kv);
				KvGoBack(map_kv);

				new clientFlags = GetUserFlagBits(client);

				//Check if admin flag set
				if (adminFlags[0] != '\0' && !(clientFlags & ReadFlagString(adminFlags)))
				{
					//TODO: Change to translation phrase
					ReplyToCommand(client, "[UMC] Could not find map \"%s\"", arg);
				}
				else
				{
					//Nominate it.
					NominateMap(client, arg, groupName, nomGroup);
				}
			}

		}
		else if (!DisplayNominationMenu(client))
		{
			ReplyToCommand(client, "[UMC] %t", "No Nominate Nextmap");
		}
	}

	return Plugin_Handled;
}

//************************************************************************************************//
//                                           NOMINATIONS                                          //
//************************************************************************************************//

//titan (#7047): no map of the list has the typed name. When it is a part of one map's name, that map is nominated. The
//command runs again with the map's own name, so titan-mapfetch sees it and can refuse or download it. More maps: the
//client gets their names.
SearchMap(client, const String:typed[], bool:chat)
{
	ArrayList maps = new ArrayList(ByteCountToCells(MAP_LENGTH));
	ArrayList names = new ArrayList(ByteCountToCells(MAP_LENGTH));
	new String:map[MAP_LENGTH], String:line[256];
	new bool:whole;
	new count = UMC_SearchMaps(map_kv, typed, maps, names, whole);

	if (count == 1)
	{
		GetArrayString(maps, 0, map, sizeof(map));
	}
	else if (count > 1)
	{
		UMC_SearchLine(names, line, sizeof(line));
		Format(line, sizeof(line), "%d maps have \"%s\" in their name: %s", count, typed, line);
	}
	else
	{
		//TODO: Change to translation phrase
		FormatEx(line, sizeof(line), "Could not find map \"%s\"", typed);
	}
	CloseHandle(maps);
	CloseHandle(names);

	if (count == 1)
	{
		LogUMCMessage("\"%s\" is a part of '%s'", typed, map);
		FakeClientCommand(client, "sm_nominate %s", map);
	}
	else if (chat)
	{
		PrintToChat(client, "[UMC] %s", line);
	}
	else
	{
		ReplyToCommand(client, "[UMC] %s", line);
	}
}

//titan (#3200): nominates the map for the client and tells everyone. UMC refuses a map that is
//nominated already and keeps the client's older one: then only the client is told.
NominateMap(client, const String:map[], const String:group[], const String:nomGroup[])
{
	if (!UMC_NominateMap(map_kv, map, group, client, nomGroup))
	{
		PrintToChat(client, "[UMC] %s is already nominated.", map);
		return;
	}

	//Display a message.
	//titan (#1285): the phrase takes the name, in team colour; the line is logged too.
	decl String:chatName[UMC_CHAT_NAME];
	UMC_ChatName(client, chatName, sizeof(chatName));
	PrintToChatAll("[UMC] %t", "Player Nomination", chatName, map);
	LogMessage("%N nominated %s", client, map);
	LogUMCMessage("%N has nominated '%s' from group '%s'", client, map, group);
}

//Displays a nomination menu to the given client.
bool:DisplayNominationMenu(client)
{
	if (!can_nominate)
	{
		return false;
	}

	LogUMCMessage("%N wants to nominate a map.", client);

	//Build the menu
	new Handle:menu = TimedNominationMenu(client, GetConVarBool(cvar_nominate_tiered));

	//Display the menu if the menu was built successfully.
	if (menu != INVALID_HANDLE)
	{
		return DisplayMenu(menu, client, GetConVarInt(cvar_nominate_time));
	}

	return false;
}

//titan: builds the menu of groups, or of the maps of one group (of all maps without one). The log says how long the
//server stood still for it (titantf/titan#5833). The menu of groups can turn out to be the maps of the only group (#7083).
Handle:TimedNominationMenu(client, bool:groups, const String:cat[]=INVALID_GROUP)
{
	UMC_DropChristmas(umc_mapcycle, map_kv, false); //titan (#6997): the season may have ended on this map
	new Handle:timer = CreateProfiler();
	StartProfiling(timer);
	new Handle:menu = groups ? BuildTieredNominationMenu(client, groups) : BuildNominationMenu(client, cat);
	StopProfiling(timer);

	LogUMCMessage("NOMINATE MENU: The server took %.0f ms to put the list of %d %s together.",
		GetProfilerTime(timer) * 1000.0, menu == INVALID_HANDLE ? 0 : GetMenuItemCount(menu), groups ? "groups" : "maps");
	CloseHandle(timer);
	return menu;
}

//titan (#7083): closes the rows of a menu of maps, unless the client has a newer one: then they are closed already.
CloseMenuRows(client, Handle:menu)
{
	if (menu != INVALID_HANDLE && nom_menu_maps[client] == menu)
	{
		CloseHandleEx(nom_menu_groups[client]);
		CloseHandleEx(nom_menu_nomgroups[client]);
		nom_menu_maps[client] = INVALID_HANDLE;
	}
}

//titan (#7083): what umc_groups.inc asks for each map.
public bool:IsNominated(const String:map[], const String:group[])
{
	return UMC_IsMapNominated(map, group);
}

//Creates and returns the Nomination menu for the given client.
Handle:BuildNominationMenu(client, const String:cat[]=INVALID_GROUP, bool:back=true)
{
	//Initialize the menu
	new Handle:menu = CreateMenu(Handle_NominationMenu, MenuAction_Display);

	//Set the title.
	SetMenuTitle(menu, "%T", "Nomination Menu Title", LANG_SERVER);

	if (back && !StrEqual(cat, INVALID_GROUP))
	{
		//Make it so we can return to the previous menu.
		SetMenuExitBackButton(menu, true);
	}

	KvRewind(map_kv);

	//Copy over for template processing
	new Handle:dispKV = CreateKeyValues("umc_mapcycle");
	KvCopySubkeys(map_kv, dispKV);

	//Get map array.
	new Handle:mapArray = UMC_CreateValidMapArray(map_kv, umc_mapcycle, cat, true, false);

	if (GetConVarBool(cvar_sort))
	{
		SortMapTrieArray(mapArray);
	}

	new size = GetArraySize(mapArray);
	if (size == 0)
	{
		LogError("No maps available to be nominated.");
		CloseHandle(menu);
		CloseHandle(mapArray);
		CloseHandle(dispKV);
		return INVALID_HANDLE;
	}

	//Variables
	new numCells = ByteCountToCells(MAP_LENGTH);
	new Handle:menuGroups = CreateArray(numCells);
	new Handle:menuNomGroups = CreateArray(numCells);
	new Handle:menuItems = CreateArray(numCells);
	new Handle:menuItemDisplay = CreateArray(numCells);
	decl String:display[MAP_LENGTH];
	new Handle:mapTrie = INVALID_HANDLE;
	decl String:mapBuff[MAP_LENGTH], String:groupBuff[MAP_LENGTH];
	decl String:group[MAP_LENGTH];

	decl String:dAdminFlags[64], String:gAdminFlags[64], String:mAdminFlags[64];
	GetConVarString(cvar_flags, dAdminFlags, sizeof(dAdminFlags));
	new clientFlags = GetUserFlagBits(client);

	for (new i = 0; i < size; i++)
	{
		mapTrie = GetArrayCell(mapArray, i);
		GetTrieString(mapTrie, MAP_TRIE_MAP_KEY, mapBuff, sizeof(mapBuff));
		GetTrieString(mapTrie, MAP_TRIE_GROUP_KEY, groupBuff, sizeof(groupBuff));

		KvJumpToKey(map_kv, groupBuff);

		KvGetString(map_kv, "nominate_group", group, sizeof(group), INVALID_GROUP);

		if (StrEqual(group, INVALID_GROUP))
		{
			strcopy(group, sizeof(group), groupBuff);
		}

		if (UMC_IsMapNominated(mapBuff, group))
		{
			KvGoBack(map_kv);
			continue;
		}

		KvGetString(map_kv, NOMINATE_ADMINFLAG_KEY, gAdminFlags, sizeof(gAdminFlags), dAdminFlags);

		KvJumpToKey(map_kv, mapBuff);

		KvGetString(map_kv, NOMINATE_ADMINFLAG_KEY, mAdminFlags, sizeof(mAdminFlags), gAdminFlags);

		//Check if admin flag set
		if (mAdminFlags[0] != '\0')
		{
			//Check if player has admin flag
			if (!(clientFlags & ReadFlagString(mAdminFlags)))
			{
				KvRewind(map_kv); //titan (#3200): or the next map is looked up inside this one.
				continue;
			}
		}

		//Get the name of the current map.
		KvGetSectionName(map_kv, mapBuff, sizeof(mapBuff));

		//Get the display string.
		UMC_FormatDisplayString(display, sizeof(display), dispKV, mapBuff, groupBuff);

		//Add map data to the arrays.
		PushArrayString(menuItems, mapBuff);
		PushArrayString(menuItemDisplay, display);
		PushArrayString(menuGroups, groupBuff);
		PushArrayString(menuNomGroups, group);

		KvRewind(map_kv);
	}

	//Add all maps from the nominations array to the menu.
	AddArrayToMenu(menu, menuItems, menuItemDisplay);

	//No longer need the arrays.
	CloseHandle(menuItems);
	CloseHandle(menuItemDisplay);
	ClearHandleArray(mapArray);
	CloseHandle(mapArray);

	//Or the display KV
	CloseHandle(dispKV);

	//titan (#3200): a menu without rows is never shown, so there is no menu.
	if (GetMenuItemCount(menu) == 0)
	{
		CloseHandle(menu);
		CloseHandle(menuGroups);
		CloseHandle(menuNomGroups);
		return INVALID_HANDLE;
	}

	//titan (#7083): the client's old menu of maps, if one is still open, ends when this one is shown.
	CloseMenuRows(client, nom_menu_maps[client]);
	nom_menu_groups[client] = menuGroups;
	nom_menu_nomgroups[client] = menuNomGroups;
	nom_menu_maps[client] = menu;

	//Success!
	return menu;
}

//Creates the first part of a tiered Nomination menu.
//titan (#7083): with one group to choose from it is the menu of that group's maps, without a way back, and `groups`
//becomes false.
Handle:BuildTieredNominationMenu(client, &bool:groups)
{
	KvRewind(map_kv);

	//Get group array.
	new Handle:validArray = UMC_CreateValidMapGroupArray(map_kv, umc_mapcycle, true, false);

	//Log an error and return nothing if the number of maps available to be nominated
	if (GetArraySize(validArray) == 0)
	{
		LogError("No maps available to be nominated.");
		CloseHandle(validArray);
		return INVALID_HANDLE;
	}

	//Keep the groups with a map that is not nominated and that the client has the admin flags for.
	decl String:dAdminFlags[64];
	GetConVarString(cvar_flags, dAdminFlags, sizeof(dAdminFlags));
	new Handle:groupArray = UMC_FreeGroups(map_kv, validArray, GetUserFlagBits(client), dAdminFlags, IsNominated);
	CloseHandle(validArray);

	new Handle:menu = INVALID_HANDLE;
	decl String:onlyGroup[MAP_LENGTH];
	if (UMC_OnlyGroup(groupArray, onlyGroup, sizeof(onlyGroup)))
	{
		groups = false;
		menu = BuildNominationMenu(client, onlyGroup, false);
	}
	else if (GetArraySize(groupArray) > 0) //titan (#3200): a menu without rows is never shown, so there is no menu.
	{
		menu = CreateMenu(Handle_TieredNominationMenu, MenuAction_Display);
		AddArrayToMenu(menu, groupArray);
	}

	//No longer need the array.
	CloseHandle(groupArray);

	return menu;
}

// Called when the client has picked an item in the nomination menu.
public Handle_NominationMenu(Handle:menu, MenuAction:action, client, param2)
{
	switch (action)
	{
		case MenuAction_Select: //The client has picked something.
		{
			//Get the selected map.
			decl String:map[MAP_LENGTH], String:group[MAP_LENGTH], String:nomGroup[MAP_LENGTH];
			GetMenuItem(menu, param2, map, sizeof(map));
			GetArrayString(nom_menu_groups[client], param2, group, sizeof(group));
			GetArrayString(nom_menu_nomgroups[client], param2, nomGroup, sizeof(nomGroup));
			KvRewind(map_kv);

			//titan (#3200): the vote can have ended while the menu was open.
			if (vote_completed || !can_nominate)
			{
				PrintToChat(client, "[UMC] %t", "No Nominate Nextmap");
			}
			else
			{
				//Nominate it.
				NominateMap(client, map, group, nomGroup);
			}

			//Close handles for stored data for the client's menu.
			CloseMenuRows(client, menu);
		}
		case MenuAction_End: //The client has closed the menu.
		{
			//We're done here.
			CloseHandle(menu);
		}
		case MenuAction_Display: //the menu is being displayed
		{
			new Handle:panel = Handle:param2;
			decl String:buffer[255];
			FormatEx(buffer, sizeof(buffer), "%T", "Nomination Menu Title", client);
			SetPanelTitle(panel, buffer);
		}
		case MenuAction_Cancel:
		{
			if (param2 == MenuCancel_ExitBack)
			{
				//Build the menu
				new Handle:newmenu = TimedNominationMenu(client, true);

				//Display the menu if the menu was built successfully.
				if (newmenu != INVALID_HANDLE)
				{
					DisplayMenu(newmenu, client, GetConVarInt(cvar_nominate_time));
				}
				else //titan (#7083): others nominated the last maps meanwhile.
				{
					PrintToChat(client, "[UMC] %t", "No Nominate Nextmap");
				}
			}

			//Close handles for stored data for the client's menu.
			CloseMenuRows(client, menu);
		}
	}
}

//Handles the first-stage tiered nomination menu.
public Handle_TieredNominationMenu(Handle:menu, MenuAction:action, client, param2)
{
	if (action == MenuAction_Select)
	{
		decl String:cat[MAP_LENGTH];
		GetMenuItem(menu, param2, cat, sizeof(cat));

		//Build the menu
		new Handle:newmenu = TimedNominationMenu(client, false, cat);

		//titan (#3200): its last free map was nominated while the menu was open: say so, back to the groups.
		if (newmenu == INVALID_HANDLE)
		{
			PrintToChat(client, "[UMC] No map of %s can be nominated right now.", cat);
			newmenu = TimedNominationMenu(client, true);
		}

		//Display the menu if the menu was built successfully.
		if (newmenu != INVALID_HANDLE)
		{
			DisplayMenu(newmenu, client, GetConVarInt(cvar_nominate_time));
		}
	}
	else if (action != MenuAction_Cancel) //titan (#3200): this menu has no arrays to close.
	{
		Handle_NominationMenu(menu, action, client, param2);
	}
}

//************************************************************************************************//
//                                   ULTIMATE MAPCHOOSER EVENTS                                   //
//************************************************************************************************//

//Called when UMC requests that the mapcycle should be reloaded.
public UMC_RequestReloadMapcycle()
{
	can_nominate = ReloadMapcycle();

	if (can_nominate)
	{
		RemovePreviousMapsFromCycle();
	}
}


//Called when UMC has set a next map.
public UMC_OnNextmapSet(Handle:kv, const String:map[], const String:group[], const String:display[])
{
	vote_completed = true;
}

//Called when UMC has extended a map.
public UMC_OnMapExtended()
{
	vote_completed = false;
}

//Called when UMC requests that the mapcycle is printed to the console.
public UMC_DisplayMapCycle(client, bool:filtered)
{
	PrintToConsole(client, "Module: Nominations");

	if (filtered)
	{
		PrintToConsole(client, "Maps available to nominate:");
		new Handle:filteredMapcycle = UMC_FilterMapcycle(map_kv, umc_mapcycle, true, false);

		PrintKvToConsole(filteredMapcycle, client);
		CloseHandle(filteredMapcycle);
		PrintToConsole(client, "Maps available for map change (if nominated):");

		filteredMapcycle = UMC_FilterMapcycle(map_kv, umc_mapcycle, true, true);
		PrintKvToConsole(filteredMapcycle, client);
		CloseHandle(filteredMapcycle);
	}
	else
	{
		PrintKvToConsole(umc_mapcycle, client);
	}
}
