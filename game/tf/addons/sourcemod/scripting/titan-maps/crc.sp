// titan-maps: CRC32 (IEEE 802.3 / zlib, the same value as `Bun.hash.crc32`), four bytes at a time, and the file that keeps
// those of the maps this server had: one line "<CRC as int> <map>|<size>|<mtime>" for each (titantf/titan#6833).
// Tests: tests/test-titan-maps-crc.sp.

/** s_iCrc<n>[b]: byte b followed by n zero bytes. Four arrays, as [4][256] costs one more lookup for each byte. */
static int s_iCrc0[256], s_iCrc1[256], s_iCrc2[256], s_iCrc3[256];
/** "<map>|<size>|<mtime>" -> CRC as int. */
static StringMap s_hCrcs;
static char s_sCrcFile[PLATFORM_MAX_PATH];

void Crc_Init()
{
	for (int n = 0; n < 256; n++)
	{
		int c = n;
		for (int k = 0; k < 8; k++)
		{
			c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
		}
		s_iCrc0[n] = c;
	}
	for (int n = 0; n < 256; n++)
	{
		s_iCrc1[n] = s_iCrc0[s_iCrc0[n] & 0xFF] ^ (s_iCrc0[n] >>> 8);
		s_iCrc2[n] = s_iCrc0[s_iCrc1[n] & 0xFF] ^ (s_iCrc1[n] >>> 8);
		s_iCrc3[n] = s_iCrc0[s_iCrc2[n] & 0xFF] ^ (s_iCrc2[n] >>> 8);
	}
}

/** CRC32 of `words` (four bytes of the file per cell) continued from `crc` (start with 0). */
int Crc_Words(int crc, const int[] words, int count)
{
	int c = ~crc;
	for (int i = 0; i < count; i++)
	{
		c ^= words[i];
		c = s_iCrc3[c & 0xFF] ^ s_iCrc2[(c >>> 8) & 0xFF] ^ s_iCrc1[(c >>> 16) & 0xFF] ^ s_iCrc0[c >>> 24];
	}
	return ~c;
}

/** The same for one byte per cell: the last bytes of a file. */
int Crc_Bytes(int crc, const int[] bytes, int count)
{
	int c = ~crc;
	for (int i = 0; i < count; i++)
	{
		c = s_iCrc0[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
	}
	return ~c;
}

void Crc_Load(const char[] path)
{
	strcopy(s_sCrcFile, sizeof(s_sCrcFile), path);
	delete s_hCrcs;
	s_hCrcs = new StringMap();
	File file = OpenFile(path, "r");
	if (file == null)
	{
		return;
	}
	char line[256];
	while (file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		int crc;
		int used = StringToIntEx(line, crc);
		if (used > 0 && line[used] == ' ')
		{
			s_hCrcs.SetValue(line[used + 1], crc);
		}
	}
	delete file;
}

bool Crc_Get(const char[] key, int &crc)
{
	return s_hCrcs.GetValue(key, crc);
}

void Crc_Keep(const char[] key, int crc)
{
	s_hCrcs.SetValue(key, crc);
	File file = OpenFile(s_sCrcFile, "a");
	if (file == null)
	{
		LogError("Cannot write %s: this map's file is read again after the next start.", s_sCrcFile);
		return;
	}
	file.WriteLine("%d %s", crc, key);
	delete file;
}
