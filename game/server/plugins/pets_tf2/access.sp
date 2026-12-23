// pets_tf2: who may have which pet (titantf/titan#1444). pets.cfg's adminflag makes three groups: "" is free for
// everyone, "t" needs Titan+, any other flag is for staff with that flag.
// Titan+ is the account's real status from titan-api (profile.plus), the one the other perks read. The admin flag
// alone counts only for staff, while the account is still loading, and on a server without titan-api.
// The status is read in the menus, at every spawn and every 3 seconds, and kept here: PetThink asks every tick.
// A saved pet that needs Titan+ stays saved when Titan+ ends. It is only not shown, and comes back with Titan+.

enum { GROUP_FREE, GROUP_PLUS, GROUP_STAFF, GROUP_COUNT };

char g_GroupName[GROUP_COUNT][] = { "Free", "Titan+", "Staff" };

#define PLUS_FLAGS (ADMFLAG_CUSTOM4 | ADMFLAG_CUSTOM6) // the flags a plain Titan+ player gets

static bool g_Api;                   // titan-api is loaded
static bool g_Plus[MAXPLAYERS + 1];  // has Titan+, as last read
static bool g_Known[MAXPLAYERS + 1]; // g_Plus is the real status, not a guess while the account loads
static int g_Flags[MAXPLAYERS + 1];  // admin flags, as last read
static bool g_Told[MAXPLAYERS + 1];  // was told that the saved pet needs Titan+

public void OnAllPluginsLoaded()
{
	g_Api = LibraryExists(TITAN_API_LIBRARY);
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
		g_Api = true;
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
		g_Api = false;
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Access_Check(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "profile"))
		Access_Check(client);
}

/** A new connection: nothing is known about the player yet. */
void Access_Reset(int client)
{
	g_Plus[client] = false;
	g_Known[client] = false;
	g_Flags[client] = 0;
	g_Told[client] = false;
}

/** The group of a pet with these pets.cfg flags. */
int PetGroup(int flags)
{
	if (flags == 0)
		return GROUP_FREE;
	return (flags & ADMFLAG_CUSTOM6) != 0 ? GROUP_PLUS : GROUP_STAFF;
}

/** Whether the player may have pet `type` (one that exists), by the status last read. */
bool PetAllowed(int client, int type)
{
	switch (g_Pet[type].group)
	{
		case GROUP_FREE: return true;
		case GROUP_PLUS: return g_Plus[client];
	}
	return (g_Flags[client] & (g_Pet[type].flags | ADMFLAG_ROOT)) != 0;
}

/** The saved pet when the player may not have it now, else 0. */
int LockedPet(int client)
{
	int type = g_Type[client];
	return PetExists(type) && !PetAllowed(client, type) ? type : 0;
}

/** Reads the player's status again, and puts a pet away that the player may not have any more. */
void Access_Check(int client)
{
	if (!IsClientInGame(client))
		return;
	Access_Read(client);
	if (LockedPet(client) == 0 || PetEntity(client) == -1)
		return;
	KillPet(client, true);
	Access_Tell(client);
}

static void Access_Read(int client)
{
	g_Flags[client] = GetUserFlagBits(client);
	bool flag = (g_Flags[client] & (ADMFLAG_CUSTOM6 | ADMFLAG_ROOT)) != 0;
	if (!g_Api)
	{
		g_Known[client] = true;
		g_Plus[client] = flag;
		return;
	}
	bool active;
	if (!TitanAPI_IsPlayerLoaded(client) || !TitanAPI_GetBool(client, "profile.plus.active", active))
	{
		// Still loading: the flag, or what was read before. Nobody loses a pet to a slow answer.
		g_Known[client] = false;
		g_Plus[client] = g_Plus[client] || flag;
		return;
	}
	// `active` is from the last load of the account, so Titan+ that ends while playing shows only in the date.
	int expires;
	if (active && TitanAPI_GetInt(client, "profile.plus.expiresAt", expires) && expires > 0 && expires <= TitanAPI_Now())
		active = false;
	g_Known[client] = true;
	g_Plus[client] = active || (flag && (g_Flags[client] & ~PLUS_FLAGS) != 0);
}

/** Tells the player, once per connection, why the saved pet is not there. */
void Access_Tell(int client)
{
	int type = LockedPet(client);
	if (type == 0 || g_Told[client] || !g_Known[client])
		return;
	g_Told[client] = true;
	LogMessage("player #%d: saved pet %d (%s) not shown, no access", GetClientUserId(client), type, g_Pet[type].name);
	if (g_Pet[type].group == GROUP_PLUS)
		PrintToChat(client, TITAN_TAG ... "Your pet %s needs Titan+. It stays saved for when you have Titan+ (titan.tf/plus). Pick a free pet with !pets.", g_Pet[type].name);
	else
		PrintToChat(client, TITAN_TAG ... "Your pet %s is for staff only. Pick another pet with !pets.", g_Pet[type].name);
}

/** The answer to a player who picks a pet they may not have. */
void Access_Refuse(int client, int type)
{
	LogMessage("player #%d: pet %d (%s) refused, no access", GetClientUserId(client), type, g_Pet[type].name);
	if (g_Pet[type].group != GROUP_PLUS)
		PrintToChat(client, TITAN_TAG ... "%s is for staff only.", g_Pet[type].name);
	else if (g_Known[client])
		PrintToChat(client, TITAN_TAG ... "%s is a Titan+ pet. Get Titan+ at titan.tf/plus or type /plus.", g_Pet[type].name);
	else
		PrintToChat(client, TITAN_TAG ... "%s is a Titan+ pet and your account is still loading. Try again in a moment.", g_Pet[type].name);
}
