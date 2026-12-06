// Stands in for MAME's logmacro.h (see emu.h): logging does nothing. UGM's own work (MIT OR Apache-2.0).
#pragma once
#define LOG(...) do { } while (0)
#define LOGMASKED(mask, ...) do { } while (0)
