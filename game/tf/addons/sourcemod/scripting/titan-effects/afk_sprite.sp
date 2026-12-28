// titan-effects: the AFK sprite's art (#833) and the one a player equipped
// (#1435). The moon is everyone's, with nothing in the `afksprite` slot. The
// other designs are items of type "AFK Sprite" whose function names the design;
// its art is materials/Titan2/Content/Misc/AFK_<file>.vmt. All of them are default
// Titan content (configs/titan/content-defaults.txt); clients fetch the moon and
// the designs worn.sp offers on this map (#1690). A design that is not offered or
// this server does not have shows the moon. The sprite is drawn and removed here when the player goes
// AFK or comes back (`!afk` or the idle detector, include/titan/afk.inc,
// #1418); whether it may be drawn is decided in emote.sp and emote_pure.sp.

#define EMOTE_AFK_PREFIX "materials/Titan2/Content/Misc/AFK_"
#define EMOTE_AFK_SPRITE "materials/Titan2/Content/Misc/AFK_Moon.vmt"
#define EMOTE_AFK_TEXTURE "materials/Titan2/Content/Misc/AFK_Moon.vtf"

/** Item functions: the keys of AFK_SPRITES (packages/contracts/src/afk-sprites.ts). */
static const char s_AfkSprites[][] =
{
	"BreadTeleporter", "CamperVan", "ClampedCart", "Classic_Outline", "Coffee", "Cutout",
	"Doctor", "DoveNest", "Fishing", "Hourglass", "Hungover", "Pyroland",
	"RespawnTimer", "Sandvich", "Sentry", "SleepingEye", "Snore", "SnowGlobe",
	"Toolbox", "Unplugged"
};
/** The file of each design, in the same order. New art gets a new file name: players keep a file under its name. */
static const char s_AfkFiles[sizeof(s_AfkSprites)][] =
{
	"BreadTeleporter", "CamperVan", "ClampedCart", "Classic_Outline", "CoffeeHat", "Cutout",
	"Doctor", "DoveNest", "Fishing", "HourglassBars", "Hungover", "Pyroland",
	"RespawnTimer", "Sandvich", "Sentry", "SleepingEye", "Snore", "SnowedIn",
	"Toolbox", "Unplugged"
};
/** Its files are on this server and precached for this map. */
static bool s_bAfkLoaded[sizeof(s_AfkSprites)];

void AfkSprite_OnMapStart()
{
	PrecacheModel(EMOTE_AFK_SPRITE, true);
	AddFileToDownloadsTable(EMOTE_AFK_SPRITE);
	AddFileToDownloadsTable(EMOTE_AFK_TEXTURE);

	int loaded = AfkSprite_HasFiles(EMOTE_AFK_SPRITE, EMOTE_AFK_TEXTURE) ? 1 : 0;
	char material[PLATFORM_MAX_PATH];
	char texture[PLATFORM_MAX_PATH];
	for (int i = 0; i < sizeof(s_AfkSprites); i++)
	{
		FormatEx(material, sizeof(material), "%s%s.vmt", EMOTE_AFK_PREFIX, s_AfkFiles[i]);
		FormatEx(texture, sizeof(texture), "%s%s.vtf", EMOTE_AFK_PREFIX, s_AfkFiles[i]);
		s_bAfkLoaded[i] = AfkSprite_HasFiles(material, texture) && PrecacheModel(material, true) > 0;
		if (s_bAfkLoaded[i])
		{
			loaded++;
		}
	}
	LogMessage("AFK sprites loaded: %d of %d", loaded, sizeof(s_AfkSprites) + 1);
}

/** Both files of a design are on this server. */
static bool AfkSprite_HasFiles(const char[] material, const char[] texture)
{
	return Titan_ServerHasFile(material) && Titan_ServerHasFile(texture);
}

/** The material of the design with this item function; false when there is none. */
bool AfkSprite_Material(const char[] itemFunction, char[] material, int maxlen)
{
	for (int i = 0; i < sizeof(s_AfkSprites); i++)
	{
		if (StrEqual(itemFunction, s_AfkSprites[i]))
		{
			FormatEx(material, maxlen, "%s%s.vmt", EMOTE_AFK_PREFIX, s_AfkFiles[i]);
			return true;
		}
	}
	return false;
}

/** The sprite a player shows while AFK: the equipped one, else the moon. */
void AfkSprite_For(int client, char[] sprite, int maxlen)
{
	for (int i = 0; i < sizeof(s_AfkSprites); i++)
	{
		if (s_bAfkLoaded[i] && StrEqual(g_sAfkSprite[client], s_AfkSprites[i]))
		{
			FormatEx(sprite, maxlen, "%s%s.vmt", EMOTE_AFK_PREFIX, s_AfkFiles[i]);
			Worn_Used(sprite); // the next map offers it
			if (Worn_IsListed(sprite))
			{
				return;
			}
			break;
		}
	}
	strcopy(sprite, maxlen, EMOTE_AFK_SPRITE);
}

/** Any AFK sprite, the moon or an equipped one. */
bool Emote_IsAfkSprite(const char[] sprite)
{
	return StrContains(sprite, EMOTE_AFK_PREFIX, false) == 0;
}

/** The emote each player's AFK sprite took the place of, "" for none (#3875). */
static char s_sAfkEmote[MAXPLAYERS + 1][PLATFORM_MAX_PATH];

/** Before `sprite` takes the place of what the player shows: keep their emote for when they are back. */
void AfkSprite_Keep(int client, const char[] sprite)
{
	if (Emote_IsAfkSprite(sprite) && g_sCurrentEmote[client][0] != '\0' && !Emote_IsAfkSprite(g_sCurrentEmote[client]))
	{
		strcopy(s_sAfkEmote[client], sizeof(s_sAfkEmote[]), g_sCurrentEmote[client]);
	}
}

/** The player picked or removed an emote, or is new: nothing comes back. */
void AfkSprite_Forget(int client)
{
	s_sAfkEmote[client][0] = '\0';
}

/** The player is not AFK any more: the sprite goes, their emote comes back (dead or hidden: later). */
void AfkSprite_Gone(int client)
{
	if (Emote_HasAfk(client))
	{
		Emote_Remove(client, true);
	}
	if (s_sAfkEmote[client][0] != '\0' && g_sCurrentEmote[client][0] == '\0')
	{
		strcopy(g_sCurrentEmote[client], sizeof(g_sCurrentEmote[]), s_sAfkEmote[client]);
		Emote_Show(client);
	}
	AfkSprite_Forget(client);
}

/** <titan/afk>: the player went AFK or came back, one frame ago. */
void TitanAfk_OnChanged(int client, bool afk)
{
	if (!Effects_IsHuman(client))
	{
		return;
	}
	if (!afk)
	{
		AfkSprite_Gone(client);
	}
	else if (Emote_MayDraw(client, EMOTE_AFK_SPRITE))
	{
		char sprite[PLATFORM_MAX_PATH];
		AfkSprite_For(client, sprite, sizeof(sprite));
		Emote_Create(client, sprite);
	}
}
