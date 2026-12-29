$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force out | Out-Null
$src = @'
using System; using System.IO; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Ask {
  [DllImport("kernel32.dll")] static extern int MultiByteToWideChar(uint cp, uint f, byte[] a, int n, [Out] ushort[] b, int m);
  [DllImport("kernel32.dll")] static extern int WideCharToMultiByte(uint cp, uint f, ushort[] a, int n, [Out] byte[] b, int m, IntPtr d, IntPtr u);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool GetStringTypeW(uint t, ushort[] a, int n, [Out] ushort[] b);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern int LCMapStringW(uint l, uint f, ushort[] a, int n, [Out] ushort[] b, int m);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern int GetLocaleInfoW(uint l, uint t, StringBuilder b, int m);
  [DllImport("kernel32.dll")] static extern bool GetCPInfo(uint cp, [Out] byte[] b);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr h);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr h, IntPtr o);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [DllImport("gdi32.dll", CharSet=CharSet.Unicode)] static extern IntPtr CreateFontW(int h,int w,int e,int o,int we,uint i,uint u,uint s,uint cs,uint op,uint cp,uint q,uint pf,string face);
  [DllImport("gdi32.dll")] static extern bool GetCharWidth32W(IntPtr h, uint a, uint b, [Out] int[] w);
  [DllImport("gdi32.dll")] static extern bool GetTextMetricsW(IntPtr h, [Out] byte[] tm);
  [DllImport("gdi32.dll", CharSet=CharSet.Unicode)] static extern int GetTextFaceW(IntPtr h, int n, StringBuilder s);
  [DllImport("gdi32.dll")] static extern int GetTextCharset(IntPtr h);
  [DllImport("gdi32.dll")] static extern int EnumFontFamiliesExW(IntPtr h, byte[] lf, Cb cb, IntPtr p, uint f);
  delegate int Cb(IntPtr lf, IntPtr tm, uint type, IntPtr p);
  static void W(string n, Action<StreamWriter> f) { using (var s = new StreamWriter("out/" + n, false, new UTF8Encoding(false))) f(s); }
  public static void Go() {
    W("to-wide.txt", s => { for (int a = 0; a < 256; a++) { var o = new ushort[4]; int n = MultiByteToWideChar(932, 0, new[]{(byte)a}, 1, o, 4); s.WriteLine("{0:x2} {1} {2:x4}", a, n, o[0]); }
      for (int a = 0x80; a < 256; a++) for (int b = 0; b < 256; b++) { var o = new ushort[4]; int n = MultiByteToWideChar(932, 0, new[]{(byte)a,(byte)b}, 2, o, 4); s.WriteLine("{0:x2}{1:x2} {2} {3:x4} {4:x4}", a, b, n, o[0], o[1]); } });
    W("from-wide.txt", s => { for (int c = 0; c < 65536; c++) { var o = new byte[4]; int n = WideCharToMultiByte(932, 0, new[]{(ushort)c}, 1, o, 4, IntPtr.Zero, IntPtr.Zero); s.WriteLine("{0:x4} {1} {2:x2}{3:x2}", c, n, o[0], o[1]); } });
    W("kinds.txt", s => { for (int c = 0; c < 65536; c++) { var r = new ushort[3]; for (uint t = 1; t < 4; t++) { var o = new ushort[1]; GetStringTypeW(t == 3 ? 4u : t, new[]{(ushort)c}, 1, o); r[t-1] = o[0]; } s.WriteLine("{0:x4} {1:x} {2:x} {3:x}", c, r[0], r[1], r[2]); } });
    uint[] fl = { 0x100, 0x200, 0x400000, 0x800000, 0x100000, 0x200000, 0x500000, 0xA00000 };
    foreach (uint f in fl) W("map-" + f.ToString("x") + ".txt", s => { for (int c = 1; c < 65536; c++) { var o = new ushort[4]; int n = LCMapStringW(0x411, f, new[]{(ushort)c}, 1, o, 4); if (n != 1 || o[0] != c) s.WriteLine("{0:x4} {1} {2:x4} {3:x4}", c, n, o[0], o[1]); } });
    W("locale.txt", s => { for (uint t = 1; t < 0x1100; t++) { var b = new StringBuilder(300); int n = GetLocaleInfoW(0x411, t, b, 300); if (n > 0) s.WriteLine("{0:x} {1}", t, b.ToString().Replace("\n","\\n")); } });
    W("cp.txt", s => { foreach (uint cp in new uint[]{932, 1252, 437}) { var b = new byte[32]; GetCPInfo(cp, b); s.WriteLine(cp + " " + BitConverter.ToString(b)); } });
    IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
    foreach (int cs in new[]{1, 0, 128}) W("fonts-" + cs + ".txt", s => { var lf = new byte[92]; lf[23] = (byte)cs; Cb cb = (l, t, ty, p) => { var x = new byte[92 + 128 + 64 + 64]; Marshal.Copy(l, x, 0, x.Length); var tm = new byte[60]; Marshal.Copy(t, tm, 0, 60); s.WriteLine("{0} | full {1} | style {2} | script {3} | charset {4} pf {5:x} type {6} | tm {7}", Encoding.Unicode.GetString(x, 28, 64).Split('\0')[0], Encoding.Unicode.GetString(x, 92, 128).Split('\0')[0], Encoding.Unicode.GetString(x, 220, 64).Split('\0')[0], Encoding.Unicode.GetString(x, 284, 64).Split('\0')[0], x[23], x[27], ty, BitConverter.ToString(tm)); return 1; }; EnumFontFamiliesExW(dc, lf, cb, IntPtr.Zero, 0); GC.KeepAlive(cb); });
    string[] faces = { "MS Gothic", "MS PGothic", "MS UI Gothic", "MS Mincho", "MS PMincho", "\uFF2D\uFF33 \u30B4\u30B7\u30C3\u30AF", "\uFF2D\uFF33 \uFF30\u30B4\u30B7\u30C3\u30AF", "Meiryo", "Yu Gothic", "Nonesuch", "", "Arial", "MS Sans Serif", "System" };
    foreach (string face in faces) W("widths-" + (Array.IndexOf(faces, face)) + ".txt", s => { foreach (int cs in new[]{128, 1}) { var hs = new List<int>(); for (int h = -48; h <= 48; h++) if (h != 0) hs.Add(h); hs.Add(-256); hs.Add(-2048);
      foreach (int h in hs) { if (cs == 1 && h != -12 && h != -16 && h != 12 && h != 16) continue; IntPtr f = CreateFontW(h, 0, 0, 0, 400, 0, 0, 0, (uint)cs, 0, 0, 0, 0, face); IntPtr was = SelectObject(dc, f); var tm = new byte[60]; GetTextMetricsW(dc, tm); var n = new StringBuilder(64); GetTextFaceW(dc, 64, n);
        s.WriteLine("h {0} cs {1} face {2} charset {3} tm {4}", h, cs, n, GetTextCharset(dc), BitConverter.ToString(tm));
        foreach (var r in new[]{ new uint[]{0x20,0x7E}, new uint[]{0xA0,0xFF}, new uint[]{0x3000,0x30FF}, new uint[]{0xFF01,0xFF9F}, new uint[]{0x4E00,0x4E10} }) { var w = new int[r[1]-r[0]+1]; GetCharWidth32W(dc, r[0], r[1], w); s.WriteLine("  {0:x} {1}", r[0], string.Join(" ", w)); }
        SelectObject(dc, was); DeleteObject(f); } } });
  }
}
'@
Add-Type -TypeDefinition $src
[Ask]::Go()
# Does a manifest make a program Japanese?
$t = @'
using System; using System.Runtime.InteropServices; class T { [DllImport("kernel32.dll")] static extern uint GetACP(); [DllImport("kernel32.dll")] static extern uint GetOEMCP(); static void Main(string[] a) { Console.WriteLine(GetACP() + " " + GetOEMCP()); } }
'@
foreach ($n in 'ja-JP', 'UTF-8', 'Legacy') {
  $m = "<?xml version=`"1.0`" encoding=`"UTF-8`" standalone=`"yes`"?><assembly manifestVersion=`"1.0`" xmlns=`"urn:schemas-microsoft-com:asm.v1`"><assemblyIdentity type=`"win32`" name=`"t`" version=`"1.0.0.0`"/><application xmlns=`"urn:schemas-microsoft-com:asm.v3`"><windowsSettings><activeCodePage xmlns=`"http://schemas.microsoft.com/SMI/2019/WindowsSettings`">$n</activeCodePage></windowsSettings></application></assembly>"
  Set-Content -Path "$PWD\m-$n.xml" -Value $m -Encoding utf8
  Set-Content -Path "$PWD\t.cs" -Value $t
  & "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /platform:x86 "/win32manifest:m-$n.xml" "/out:t-$n.exe" t.cs
  "$n : $(& ".\t-$n.exe")" | Add-Content out/acp.txt
}
Get-WinSystemLocale | Out-String | Add-Content out/acp.txt
Get-ChildItem C:\Windows\Fonts | Select-Object -ExpandProperty Name | Set-Content out/font-files.txt
Get-Content out/acp.txt
