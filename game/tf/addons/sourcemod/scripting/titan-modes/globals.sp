// Shared state of titan-modes: the known modes, the running one and its
// objectives and sources.

#define MODES_DIR "configs/titan/modes"
#define MODE_ID_LEN 32
#define MODE_NAME_LEN 64
#define MODE_GAMEMODE_LEN 128   // "servertype|mode name"
#define MODE_FIELD_LEN 48
#define MODE_VALUE_LEN 64

// Natives of Freak Fortress 2, used by who.boss and who.bossteam.
native int FF2_GetBossIndex(int client);
native int FF2_GetBossTeam();

/** How a mode is detected. Lists as written in the file. */
enum struct ModeDef
{
	char id[MODE_ID_LEN];
	char name[MODE_NAME_LEN];
	char servertypes[256];   // separated by "|"
	char plugins[128];       // separated by spaces
	char maps[128];          // separated by spaces
	char sets[128];          // sets of _sets.ini, separated by spaces
}

enum struct ModeObjective
{
	char code[MODE_VALUE_LEN];
	bool amount;   // class = amount (damage), else count
}

enum SourceType
{
	Source_Event,
	Source_Forward,
	Source_Command
}

/** How a field names players. */
enum WhoKind
{
	Who_None,
	Who_UserId,   // userid:<field>
	Who_Client,   // client:<field>, a client index
	Who_Bytes,    // bytes:<field>, every byte of the text is a client index
	Who_Team,     // team:<field>, everybody on that team
	Who_All       // all
}

enum struct WhoSpec
{
	WhoKind kind;
	char field[MODE_FIELD_LEN];
}

/** One event, forward or command that reports an objective. */
enum struct ModeSource
{
	SourceType type;
	char name[MODE_VALUE_LEN];
	int objective;                // index into g_hObjectives
	WhoSpec who;
	WhoSpec target;
	char amount[MODE_FIELD_LEN];  // number or field, "" = 1
	int condFirst;                // range in g_hConditions
	int condCount;
}

enum CondOp
{
	Cond_Equal,
	Cond_NotEqual,
	Cond_AtLeast,
	Cond_AtMost
}

enum struct ModeCondition
{
	char field[MODE_FIELD_LEN];
	CondOp op;
	char value[MODE_VALUE_LEN];
}

ArrayList g_hModes;        // ModeDef
ArrayList g_hObjectives;   // ModeObjective of the running mode
ArrayList g_hSources;      // ModeSource of the running mode
ArrayList g_hConditions;   // ModeCondition

ModeDef g_Mode;            // id "" = none
char g_sGamemode[MODE_GAMEMODE_LEN];
char g_sReason[256];       // why it was detected

ConVar g_cvDebug;
GlobalForward g_fwdChanged;

void Globals_Init()
{
	g_hModes = new ArrayList(sizeof(ModeDef));
	g_hObjectives = new ArrayList(sizeof(ModeObjective));
	g_hSources = new ArrayList(sizeof(ModeSource));
	g_hConditions = new ArrayList(sizeof(ModeCondition));
	g_cvDebug = CreateConVar("titan_modes_debug", "0", "Log every objective a game mode reports.", _, true, 0.0, true, 1.0);
	g_fwdChanged = new GlobalForward("TitanMode_OnChanged", ET_Ignore, Param_String, Param_String);
}

/** Next item of a separated list, trimmed. False at the end. */
bool List_Next(const char[] list, const char[] separator, int &pos, char[] item, int maxlen)
{
	while (pos != -1 && list[pos] != '\0')
	{
		int next = SplitString(list[pos], separator, item, maxlen);
		if (next == -1)
		{
			strcopy(item, maxlen, list[pos]);
			pos = -1;
		}
		else
		{
			pos += next;
		}
		TrimString(item);
		if (item[0] != '\0')
		{
			return true;
		}
	}
	return false;
}
