// titan-maps: `maps.loaded` with the BSP's CRC32 (crc.sp; 8 lower-case hex
// digits) and size. The file is read through the Valve file system (custom
// folders and Workshop maps included), BSP_WORDS cells of four bytes per frame,
// so a 100 MB map takes about a minute and a half instead of one long stall at
// map start. A map change stops the read. The result is kept per map, size and
// file time in data/titan-maps-crc.txt, so a server reads each version of a map
// once, and not again after a map change or a restart (titantf/titan#6833).

#define BSP_WORDS 4096
#define BSP_CRC_FILE "data/titan-maps-crc.txt"

File g_hBspFile;
int g_iBspCrc;
int g_iBspSize;
int g_iBspRead;
char g_sBspKey[192];
int g_iBspSerial;
/** One chunk of the file (global: too big for the plugin stack). */
int g_iBspWords[BSP_WORDS];

void Bsp_Init()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), BSP_CRC_FILE);
	Crc_Init();
	Crc_Load(path);
}

void Bsp_OnMapStart()
{
	Bsp_Stop();
	g_iBspSerial++;
	char map[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	Format(path, sizeof(path), "maps/%s.bsp", map);
	int size = FileSize(path, true);
	int mtime = GetFileTime(path, FileTime_LastChange);
	Format(g_sBspKey, sizeof(g_sBspKey), "%s|%d|%d", map, size, mtime);
	int crc;
	if (size > 0 && Crc_Get(g_sBspKey, crc))
	{
		Bsp_Send(crc, size);
		return;
	}
	g_hBspFile = size > 0 ? OpenFile(path, "rb", true) : null;
	if (g_hBspFile == null)
	{
		// The server still learns that the map runs; the version stays unknown.
		Events_Loaded("", size > 0 ? size : 0);
		return;
	}
	g_iBspCrc = 0;
	g_iBspSize = size;
	g_iBspRead = 0;
	RequestFrame(Frame_BspRead, g_iBspSerial);
}

public void Frame_BspRead(int serial)
{
	if (serial != g_iBspSerial || g_hBspFile == null)
	{
		return;
	}
	int left = g_iBspSize - g_iBspRead;
	int want = left / 4 > BSP_WORDS ? BSP_WORDS : left / 4;
	int got;
	if (want > 0)
	{
		got = g_hBspFile.Read(g_iBspWords, want, 4);
		if (got == want)
		{
			g_iBspCrc = Crc_Words(g_iBspCrc, g_iBspWords, got);
			g_iBspRead += got * 4;
			RequestFrame(Frame_BspRead, serial);
			return;
		}
	}
	else
	{
		got = left > 0 ? g_hBspFile.Read(g_iBspWords, left, 1) : 0;
		if (got == left)
		{
			g_iBspCrc = Crc_Bytes(g_iBspCrc, g_iBspWords, got);
			Bsp_Stop();
			Crc_Keep(g_sBspKey, g_iBspCrc);
			Bsp_Send(g_iBspCrc, g_iBspSize);
			return;
		}
	}
	Bsp_Stop();
	LogError("The map file ends after %d of %d bytes; its version is sent as unknown.", g_iBspRead, g_iBspSize);
	Events_Loaded("", g_iBspSize);
}

static void Bsp_Send(int crc, int size)
{
	char hex[9];
	Format(hex, sizeof(hex), "%08x", crc);
	Events_Loaded(hex, size);
}

void Bsp_Stop()
{
	delete g_hBspFile;
}
