// titan-maps: `maps.loaded` with the BSP's CRC32 (IEEE 802.3 / zlib, the
// same value as `Bun.hash.crc32` of the file, 8 lower-case hex digits) and
// size. The file is read through the Valve file system (custom folders and
// Workshop maps included) in BSP_CHUNK bytes per frame, so a 100 MB map costs
// a few milliseconds per frame for about a minute and a half instead of one
// long stall at map start. A map change stops the read. The result is kept
// per map, size and file time, so a reload of the same map is not read again.

#define BSP_CHUNK 16384

int g_iCrcTable[256];
/** "<map>|<size>|<mtime>" -> CRC as int (until the plugin reloads). */
StringMap g_hBspCrcs;

File g_hBspFile;
int g_iBspCrc;
int g_iBspSize;
int g_iBspRead;
char g_sBspKey[192];
int g_iBspSerial;
/** One chunk of the file, one byte per cell (global: too big for the plugin stack). */
int g_iBspBytes[BSP_CHUNK];

void Bsp_Init()
{
	for (int n = 0; n < 256; n++)
	{
		int c = n;
		for (int k = 0; k < 8; k++)
		{
			c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
		}
		g_iCrcTable[n] = c;
	}
	g_hBspCrcs = new StringMap();
}

/** CRC32 of `bytes` (one byte per cell) continued from `crc` (start with 0). */
int Bsp_Crc32(int crc, const int[] bytes, int count)
{
	int c = ~crc;
	for (int i = 0; i < count; i++)
	{
		c = g_iCrcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
	}
	return ~c;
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
	if (size > 0 && g_hBspCrcs.GetValue(g_sBspKey, crc))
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
	int got = g_hBspFile.Read(g_iBspBytes, sizeof(g_iBspBytes), 1);
	if (got > 0)
	{
		g_iBspCrc = Bsp_Crc32(g_iBspCrc, g_iBspBytes, got);
		g_iBspRead += got;
	}
	if (got == sizeof(g_iBspBytes))
	{
		RequestFrame(Frame_BspRead, serial);
		return;
	}
	bool complete = g_iBspRead == g_iBspSize;
	Bsp_Stop();
	if (!complete)
	{
		LogError("Read %d of %d bytes of the map file; its version is sent as unknown.", g_iBspRead, g_iBspSize);
		Events_Loaded("", g_iBspSize);
		return;
	}
	g_hBspCrcs.SetValue(g_sBspKey, g_iBspCrc);
	Bsp_Send(g_iBspCrc, g_iBspSize);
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
