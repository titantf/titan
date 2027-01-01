// pets_tf2: "Staff Pets" in !pets (titantf/titan#2012): the pets that pets.cfg keeps for staff are no items, so staff
// pick them here, with a dye and a breed. The choice is saved in the sm_pets_* cookies and on the account
// (titan-cosmetics/pets.sp). Nobody else sees any of it. A pet in the Pet slot wins over it (item.sp).

#define STAFF_ROW "staff" // the row that opens this menu
#define ROW_NONE  "0"
#define ROW_DYE   "dye"
#define ROW_BREED "breed"

/** Whether the player may pick pet `i` and this server has it. */
static bool StaffListed(int client, int i)
{
	if (g_Pet[i].missing) // the server has no model for it (#48)
		return false;
	return PetAllowed(client, i);
}

/** Whether there is a staff pet for the player, by the flags last read (Access_Check). */
bool Staff_Has(int client)
{
	for (int i = 1; i <= g_PetCount; i++)
	{
		if (StaffListed(client, i))
			return true;
	}
	return false;
}

void ShowStaff(int client, int first)
{
	Access_Check(client);
	if (!Staff_Has(client)) // no staff any more while the menu was open
		return;
	int saved = g_Type[client];
	bool picked = PetExists(saved) && PetAllowed(client, saved);
	Menu menu = new Menu(Staff_Handler);
	menu.ExitBackButton = true;
	menu.SetTitle("Animal Shelter - Staff Pets\nPet: %s\n \n", picked ? g_Pet[saved].name : "None");
	menu.AddItem(ROW_NONE, "No Pet");
	char info[8];
	for (int i = 1; i <= g_PetCount; i++)
	{
		if (!StaffListed(client, i))
			continue;
		IntToString(i, info, sizeof info);
		menu.AddItem(info, g_Pet[i].name);
	}
	bool out = picked && !Item_Filled(client) && Loan_Type(client) == 0;
	menu.AddItem(ROW_DYE, "Dye Pet", out && g_Pet[saved].canBeColored ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem(ROW_BREED, "Change Breed", out && g_Pet[saved].skins > 1 ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Staff_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowMain(client);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		if (StrEqual(info, ROW_DYE))
			ShowDye(client, 0);
		else if (StrEqual(info, ROW_BREED))
			ShowBreed(client, 0);
		else
		{
			int position = GetMenuSelectionPosition();
			StaffPick(client, StringToInt(info));
			ShowStaff(client, position);
		}
	}
	return 0;
}

/** Saves staff pet `type` (0 = no pet) and shows it. A pet the player may not have is not saved. */
static void StaffPick(int client, int type)
{
	Access_Check(client); // the flag may have gone while the menu was open
	if (type != 0 && (!PetExists(type) || !PetAllowed(client, type)))
	{
		PrintToChat(client, TITAN_TAG ... "That pet is for staff only.");
		return;
	}
	if (g_Cooldown[client])
	{
		PrintToChat(client, TITAN_TAG ... "You can't change your pet right now. Please try again later.");
		return;
	}
	if (type == g_Type[client])
		return;
	if (AreClientCookiesCached(client))
	{
		char info[8];
		IntToString(type, info, sizeof info);
		g_cType.Set(client, info);
		g_cSkin.Set(client, "0"); // the breed was of the pet before
	}
	g_Type[client] = type;
	g_Skin[client] = 0;
	if (Item_Filled(client))
		PrintToChat(client, TITAN_TAG ... "Saved. You see it once your Pet slot on titan.tf is empty.");
	else if (Loan_Type(client) > 0)
		PrintToChat(client, TITAN_TAG ... "Saved. You see it when this map is over.");
	// The pet that is out belongs to a disguise (theirs comes after it), is the one in their Pet slot, or is on loan.
	bool copies = !Loan_OwnShown(client);
	if (!copies)
		KillPet(client, true);
	if (type == 0)
		return;
	LogMessage("player #%d: staff pet %d (%s) picked", GetClientUserId(client), type, g_Pet[type].name);
	if (g_cvCooldown.IntValue >= 1)
	{
		g_Cooldown[client] = true;
		CreateTimer(float(g_cvCooldown.IntValue), Timer_Cooldown, GetClientUserId(client));
	}
	if (IsPlayerAlive(client) && !copies)
		SpawnPet(client);
}

public Action Timer_Cooldown(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
		g_Cooldown[client] = false;
	return Plugin_Stop;
}

void ShowDye(int client, int first)
{
	int dye = g_Dye[client] >= 0 && g_Dye[client] < DYE_COUNT ? g_Dye[client] : DYE_NONE;
	Menu menu = new Menu(Dye_Handler);
	menu.ExitBackButton = true;
	menu.SetTitle("Animal Shelter - Pet Dye\nCurrent Dye: %s\n \n", g_DyeName[dye]);
	char info[8];
	for (int i = 0; i < DYE_COUNT; i++)
	{
		IntToString(i, info, sizeof info);
		menu.AddItem(info, g_DyeName[i]);
	}
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Dye_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowStaff(client, 0);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		if (AreClientCookiesCached(client))
			g_cColor.Set(client, info);
		g_Dye[client] = StringToInt(info);
		int type = OwnPet(client);
		int pet = PetEntity(client);
		if (type == 0 || !g_Pet[type].canBeColored)
			PrintToChat(client, TITAN_TAG ... "Your pet cannot be permed.");
		else if (pet != -1 && Loan_OwnShown(client))
			ApplyDye(client, pet);
		ShowDye(client, GetMenuSelectionPosition());
	}
	return 0;
}

/** Name of the skin with this number in the model of pet `type`, "" when pets.cfg has none. */
static void SkinName(int type, int skin, char[] name, int maxlength)
{
	if (!Acts_Text("skin", type, skin, name, maxlength))
		name[0] = '\0';
}

void ShowBreed(int client, int first)
{
	int type = OwnPet(client);
	if (type == 0 || Loan_Type(client) > 0)
	{
		ShowStaff(client, 0);
		return;
	}
	Menu menu = new Menu(Breed_Handler);
	menu.ExitBackButton = true;
	menu.SetTitle("Animal Shelter - Choose Breed\n \n");

	char name[NAME_LEN], text[NAME_LEN + 16], info[8];
	SkinName(type, g_Skin[client], name, sizeof name);
	if (name[0] != '\0')
	{
		FormatEx(text, sizeof text, "Current Breed: %s", name);
		menu.AddItem("X", text, ITEMDRAW_DISABLED);
	}
	for (int skin = 0; skin < MAX_SKINS; skin++)
	{
		SkinName(type, skin, name, sizeof name);
		if (name[0] == '\0')
			continue;
		IntToString(skin, info, sizeof info);
		menu.AddItem(info, name);
	}
	if (menu.ItemCount == 0) // pets.cfg has no names for its skins
	{
		delete menu;
		PrintToChat(client, TITAN_TAG ... "This pet has only one breed.");
		ShowStaff(client, 0);
		return;
	}
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Breed_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
		delete menu;
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
		ShowStaff(client, 0);
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof info);
		if (AreClientCookiesCached(client))
			g_cSkin.Set(client, info);
		g_Skin[client] = StringToInt(info);
		int type = OwnPet(client);
		int pet = PetEntity(client);
		if (type > 0 && pet != -1 && Loan_OwnShown(client))
			Parts_Skin(pet, type, g_Skin[client] > 0 ? g_Skin[client] : g_Pet[type].skin);
		ShowBreed(client, GetMenuSelectionPosition());
	}
	return 0;
}
