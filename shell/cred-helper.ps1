# Credential Manager helper for UC moi (P/Invoke CredReadW/CredWriteW/CredDeleteW). ASCII only (PowerShell 5.1).
# stdin: base64(UTF-8 JSON array of ops) ; stdout: base64-free JSON array. Secrets only travel inside stdin/stdout as base64.
# Op: {op:'read'|'exists'|'write'|'delete', target, user64?, secret64?}. Never logs, never writes files.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class UcCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct CREDENTIAL {
    public int Flags; public int Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
    public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredRead(string target, int type, int flags, out IntPtr cred);
  [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredWrite(ref CREDENTIAL cred, int flags);
  [DllImport("advapi32.dll", EntryPoint = "CredDeleteW", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredDelete(string target, int type, int flags);
  [DllImport("advapi32.dll")]
  static extern void CredFree(IntPtr buffer);

  // Returns null if missing. [0]=user, [1]=secret (blob decoded as UTF-16LE, same as Python keyring).
  public static string[] Read(string target) {
    IntPtr p;
    if (!CredRead(target, 1, 0, out p)) return null;
    try {
      CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
      byte[] b = new byte[c.CredentialBlobSize];
      if (c.CredentialBlobSize > 0) Marshal.Copy(c.CredentialBlob, b, 0, c.CredentialBlobSize);
      string s = Encoding.Unicode.GetString(b);
      Array.Clear(b, 0, b.Length);
      return new string[] { c.UserName ?? "", s };
    } finally { CredFree(p); }
  }
  public static void Write(string target, string user, string secret) {
    byte[] b = Encoding.Unicode.GetBytes(secret);
    IntPtr mem = Marshal.AllocHGlobal(b.Length);
    try {
      Marshal.Copy(b, 0, mem, b.Length);
      CREDENTIAL c = new CREDENTIAL();
      c.Type = 1; c.TargetName = target; c.UserName = user; c.Persist = 3;
      c.CredentialBlobSize = b.Length; c.CredentialBlob = mem;
      if (!CredWrite(ref c, 0)) throw new Exception("CredWrite " + Marshal.GetLastWin32Error());
    } finally {
      for (int i = 0; i < b.Length; i++) Marshal.WriteByte(mem, i, 0);
      Marshal.FreeHGlobal(mem); Array.Clear(b, 0, b.Length);
    }
  }
  public static bool Delete(string target) {
    if (CredDelete(target, 1, 0)) return true;
    int e = Marshal.GetLastWin32Error();
    if (e == 1168) return false;
    throw new Exception("CredDelete " + e);
  }
}
'@

function From64([string]$s) { if (-not $s) { return '' } ; [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) }
function To64([string]$s) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s)) }

$raw = [Console]::In.ReadToEnd().Trim()
$ops = ConvertFrom-Json (From64 $raw)
$out = @()
foreach ($o in @($ops)) {
  $t = [string]$o.target
  if (-not $t -or $t.Length -gt 200) { $out += @{ ok = $false; error = 'target' }; continue }
  try {
    switch ([string]$o.op) {
      'read'   { $r = [UcCred]::Read($t); if ($r) { $out += @{ ok = $true; found = $true; user64 = (To64 $r[0]); secret64 = (To64 $r[1]) } } else { $out += @{ ok = $true; found = $false } } }
      'exists' { $r = [UcCred]::Read($t); $out += @{ ok = $true; found = [bool]$r }; $r = $null }
      'write'  { [UcCred]::Write($t, (From64 $o.user64), (From64 $o.secret64)); $out += @{ ok = $true } }
      'delete' { $out += @{ ok = $true; found = [UcCred]::Delete($t) } }
      default  { $out += @{ ok = $false; error = 'op' } }
    }
  } catch { $out += @{ ok = $false; error = 'win32' } }
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($out) -Compress))
