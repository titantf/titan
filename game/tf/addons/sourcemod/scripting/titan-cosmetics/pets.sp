// titan-cosmetics: the player's pet follows the account (titantf/titan#419; the settings
// list of #668). pets_tf2 keeps the pets, its menus and who may use which pet. This file
// keeps the choice it saved (clientprefs cookies) the same as the account's, as choices.sp
// does for building hats:
//
//   account setting   cookie of pets_tf2   value
//   petType           sm_pets_type         number of the pet in configs/pets.cfg, 0 is no pet
//   petSkin           sm_pets_skin         breed, 0 is the pet's own
//   petDye            sm_pets_color        dye, 0 is none
//   petName           sm_pets_name         !petname, empty is none
//
// A pet number means the same pet on every server, so never renumber pets.cfg. A breed belongs
// to the pet it was picked for: one saved before the pet itself is from an earlier pet and
// counts as none. A pet that is already out changes at the next spawn.

#define PETS_PLUGIN "pets_tf2.smx"
#define PET_NAME_LEN 32
#define PET_UNSEEN -1

enum PetChoice
{
	Pet_Type = 0,
	Pet_Skin,
	Pet_Dye,
	PET_CHOICES
}

static const char s_sPetKeys[PET_CHOICES][] = { "petType", "petSkin", "petDye" };
static const OldChoice s_iPetOld[PET_CHOICES] = { Old_PetType, Old_PetSkin, Old_PetDye };
static const int s_iPetMax[PET_CHOICES] = { 256, 49, 12 };

/** The plugin's values at the last look, PET_UNSEEN before the first one. */
static int s_iPet[MAXPLAYERS + 1][PET_CHOICES];
static char s_sPetName[MAXPLAYERS + 1][PET_NAME_LEN];
static bool s_bPetNameSeen[MAXPLAYERS + 1];

void Pets_Reset(int client)
{
	for (int i = 0; i < view_as<int>(PET_CHOICES); i++)
	{
		s_iPet[client][i] = PET_UNSEEN;
	}
	s_sPetName[client][0] = '\0';
	s_bPetNameSeen[client] = false;
}

/** The pets plugin is on this server and the API knows pets, so the choice can be kept. */
bool Pets_Known(int client)
{
	int account;
	char value[16];
	return Choices_Get(client, s_sPetKeys[Pet_Type], account) && Choices_GetOld(client, Old_PetType, value, sizeof(value));
}

static int Pets_Saved(int client, int choice)
{
	char value[16];
	Choices_GetOld(client, s_iPetOld[choice], value, sizeof(value));
	int number = StringToInt(value);
	return number > 0 && number <= s_iPetMax[choice] ? number : 0;
}

/** A breed is saved here that was picked for an earlier pet. */
static bool Pets_BreedIsStale(int client)
{
	return Pets_Saved(client, view_as<int>(Pet_Skin)) > 0
		&& Choices_OldTime(client, Old_PetSkin) < Choices_OldTime(client, Old_PetType);
}

static void Pets_SavedName(int client, char[] name, int maxlen)
{
	Choices_GetOld(client, Old_PetName, name, maxlen);
	// !petname cuts at a byte, so the last character can be half of one.
	Titan_Utf8Clean(name);
}

static void Pets_Save(int client, int choice, int number)
{
	char value[16];
	IntToString(number, value, sizeof(value));
	Choices_SetOld(client, s_iPetOld[choice], value);
	s_iPet[client][choice] = number;
}

/** Changes made here go to the account; anything else follows the account. */
void Pets_Sync(int client)
{
	if (!Pets_Known(client))
	{
		return;
	}
	bool reload;
	if (Pets_BreedIsStale(client))
	{
		Choices_SetOld(client, Old_PetSkin, "0");
		reload = true;
	}

	int account[PET_CHOICES];
	bool follow;
	for (int i = 0; i < view_as<int>(PET_CHOICES); i++)
	{
		if (!Choices_Get(client, s_sPetKeys[i], account[i]))
		{
			return;
		}
		int saved = Pets_Saved(client, i);
		bool changedHere = s_iPet[client][i] != PET_UNSEEN && saved != s_iPet[client][i];
		s_iPet[client][i] = saved;
		if (saved == account[i])
		{
			continue;
		}
		if (changedHere)
		{
			account[i] = saved;
			TitanAPI_SetSetting(client, s_sPetKeys[i], saved);
			LogMessage("choices: %N changed %s to %d in game, saved on the account", client, s_sPetKeys[i], saved);
			continue;
		}
		follow = true;
	}
	if (follow)
	{
		// All of them, the pet first: a breed older than its pet would count as stale.
		for (int i = 0; i < view_as<int>(PET_CHOICES); i++)
		{
			Pets_Save(client, i, account[i]);
		}
		reload = true;
	}
	if (Pets_SyncName(client))
	{
		reload = true;
	}
	if (reload)
	{
		Choices_ReloadOld(client, PETS_PLUGIN);
	}
}

/** The same for the name. True when the account's was saved here. */
static bool Pets_SyncName(int client)
{
	char name[PET_NAME_LEN], account[PET_NAME_LEN];
	if (!TitanAPI_GetSettingString(client, "petName", account, sizeof(account)))
	{
		return false;
	}
	Pets_SavedName(client, name, sizeof(name));
	bool changedHere = s_bPetNameSeen[client] && !StrEqual(name, s_sPetName[client]);
	s_bPetNameSeen[client] = true;
	strcopy(s_sPetName[client], sizeof(s_sPetName[]), name);
	if (StrEqual(name, account))
	{
		return false;
	}
	if (changedHere)
	{
		TitanAPI_SetSettingString(client, "petName", name);
		LogMessage("choices: %N changed petName in game, saved on the account", client);
		return false;
	}
	strcopy(s_sPetName[client], sizeof(s_sPetName[]), account);
	Choices_SetOld(client, Old_PetName, account);
	return true;
}

/** Sends the pet a player had on this server to the account, once (Choices_Carry). */
void Pets_Carry(int client, char[] sent, int maxlen)
{
	int type = Pets_Saved(client, view_as<int>(Pet_Type));
	if (type > 0)
	{
		// The breed goes with its pet, also when it is none, so two servers' pets never mix.
		int skin = Pets_BreedIsStale(client) ? 0 : Pets_Saved(client, view_as<int>(Pet_Skin));
		int typeAt = Choices_OldTime(client, Old_PetType);
		int skinAt = skin > 0 ? Choices_OldTime(client, Old_PetSkin) : 0;
		JSONObject pet = new JSONObject();
		pet.SetInt("petType", type);
		pet.SetInt("petSkin", skin);
		char text[48];
		FormatEx(text, sizeof(text), "petType=%d petSkin=%d", type, skin);
		Choices_SendPatch(client, pet, typeAt > skinAt ? typeAt : skinAt, text, sent, maxlen);
	}
	int dye = Pets_Saved(client, view_as<int>(Pet_Dye));
	if (dye > 0)
	{
		Choices_Send(client, "petDye", dye, Choices_OldTime(client, Old_PetDye), sent, maxlen);
	}
	char name[PET_NAME_LEN];
	Pets_SavedName(client, name, sizeof(name));
	if (name[0] != '\0')
	{
		JSONObject patch = new JSONObject();
		patch.SetString("petName", name);
		Choices_SendPatch(client, patch, Choices_OldTime(client, Old_PetName), "petName", sent, maxlen);
	}
}

/** For the "loaded from the account" log line. False when the player has no pet. */
bool Pets_Describe(int client, char[] text, int maxlen)
{
	int number[PET_CHOICES];
	for (int i = 0; i < view_as<int>(PET_CHOICES); i++)
	{
		Choices_Get(client, s_sPetKeys[i], number[i]);
	}
	FormatEx(text, maxlen, "pet=%d breed=%d dye=%d", number[Pet_Type], number[Pet_Skin], number[Pet_Dye]);
	return number[Pet_Type] > 0;
}
