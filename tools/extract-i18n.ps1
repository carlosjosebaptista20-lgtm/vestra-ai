# Vestra AI — saca los textos visibles en español de las páginas y del JavaScript.
# Escribe tools/i18n/source.txt (uno por línea). Las partes con datos se escriben como {0}, {1}…
# Uso: powershell -ExecutionPolicy Bypass -File tools\extract-i18n.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'vestra-app'
$out = Join-Path $PSScriptRoot 'i18n'
New-Item -ItemType Directory -Force $out | Out-Null

Add-Type -Language CSharp -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Text.RegularExpressions;
public static class I18nScan {
  // Recorre el JS y devuelve: cadenas '...' y "..." tal cual, y plantillas `...` con ${...} → {n}
  public static List<string> Js(string s) {
    var res = new List<string>(); int i = 0; ScanCode(s, ref i, res, '\0'); return res;
  }
  static void ScanCode(string s, ref int i, List<string> res, char stop) {
    int depth = 0;
    while (i < s.Length) {
      char c = s[i];
      if (stop == '}' && c == '{') { depth++; i++; continue; }
      if (stop == '}' && c == '}') { if (depth == 0) { i++; return; } depth--; i++; continue; }
      if (c == '/' && i + 1 < s.Length && s[i+1] == '/') { while (i < s.Length && s[i] != '\n') i++; continue; }
      if (c == '/' && i + 1 < s.Length && s[i+1] == '*') { int e = s.IndexOf("*/", i + 2); i = e < 0 ? s.Length : e + 2; continue; }
      if (c == '\'' || c == '"') { res.Add(Quoted(s, ref i, c)); continue; }
      if (c == '`') { res.Add(Template(s, ref i, res)); continue; }
      if (c == '/' && IsRegexStart(s, i)) { SkipRegex(s, ref i); continue; }
      i++;
    }
  }
  static bool IsRegexStart(string s, int i) {
    int j = i - 1; while (j >= 0 && char.IsWhiteSpace(s[j])) j--;
    if (j < 0) return true; char p = s[j];
    return "(,=:[!&|?{};+-*%<>~^".IndexOf(p) >= 0 || (j >= 5 && s.Substring(j - 5, 6) == "return");
  }
  static void SkipRegex(string s, ref int i) {
    i++; bool cls = false;
    while (i < s.Length) { char c = s[i]; if (c == '\\') { i += 2; continue; } if (c == '[') cls = true; else if (c == ']') cls = false; else if (c == '/' && !cls) { i++; break; } else if (c == '\n') break; i++; }
    while (i < s.Length && char.IsLetter(s[i])) i++;
  }
  static string Quoted(string s, ref int i, char q) {
    var sb = new StringBuilder(); i++;
    while (i < s.Length && s[i] != q) {
      if (s[i] == '\\' && i + 1 < s.Length) { char n = s[i+1]; sb.Append(n == 'n' ? '\n' : n); i += 2; continue; }
      if (s[i] == '\n') break; sb.Append(s[i]); i++;
    }
    i++; return sb.ToString();
  }
  static string Template(string s, ref int i, List<string> res) {
    var sb = new StringBuilder(); i++; int n = 0;
    while (i < s.Length && s[i] != '`') {
      if (s[i] == '\\' && i + 1 < s.Length) { sb.Append(s[i+1]); i += 2; continue; }
      if (s[i] == '$' && i + 1 < s.Length && s[i+1] == '{') { i += 2; ScanCode(s, ref i, res, '}'); sb.Append("\u0001" + (n++) + "\u0002"); continue; }
      sb.Append(s[i]); i++;
    }
    i++; return sb.ToString();
  }
}
'@

$set = New-Object 'System.Collections.Generic.SortedSet[string]' ([StringComparer]::Ordinal)
$tagRe = '<[^<>]*>'
$attrRe = '(?:placeholder|aria-label|title|alt)="([^"]*)"'

function Add-Text([string]$s) {
  $s = [System.Net.WebUtility]::HtmlDecode($s) -replace '\s+', ' '
  $s = $s.Trim()
  if ($s.Length -lt 2) { return }
  if ($s -notmatch '[A-Za-zÁÉÍÓÚÑáéíóúñü]{2}') { return }                      # sin palabras
  if ($s -match '^\{\d+\}$') { return }
  if ($s -match '^[#.\[]' -or $s -match '^(https?:|mailto:|\.\./|/)') { return } # selectores y URLs
  if ($s -cmatch '^[a-z0-9_:/.\-]+$' -and $s -notmatch '[áéíóúñ]') { return }      # claves, ids, clases sueltas
  if ($s -match '(^|\s)(text|bg|px|py|w|h|gap|rounded|flex|font|border|grid|hover|dark|lg|sm|md|items|justify|min|max|shrink|inline|col|stroke|tabular|truncate|sr)-' ) { return } # clases Tailwind
  if ($s -match '(\{|[;=])\s*$' -or $s -match '=>|\bfunction\b|\bconst\b|document\.|\.(js|css|html)\b') { return }
  if ($s -cmatch '^[A-Z_]+$') { return }
  [void]$set.Add($s)
}

function Add-Markup([string]$m) {
  foreach ($a in [regex]::Matches($m, $attrRe)) { Add-Text $a.Groups[1].Value }
  foreach ($seg in [regex]::Split($m, $tagRe)) { Add-Text $seg }
}

# Huecos de plantilla (marcados \u0001n\u0002) → {0}, {1}… numerados dentro de cada trozo
function Set-Holes([string]$seg) {
  $sb = New-Object Text.StringBuilder; $n = 0; $last = 0
  foreach ($m in [regex]::Matches($seg, "\u0001\d+\u0002")) { [void]$sb.Append($seg.Substring($last, $m.Index - $last)).Append('{' + $n + '}'); $n++; $last = $m.Index + $m.Length }
  [void]$sb.Append($seg.Substring($last)); return $sb.ToString()
}
# 1) Páginas HTML
Get-ChildItem $app -Recurse -Include *.html | Where-Object { $_.FullName -notmatch '\\supabase\\' } | ForEach-Object {
  $t = [IO.File]::ReadAllText($_.FullName, [Text.Encoding]::UTF8)
  $t = [regex]::Replace($t, '(?s)<script.*?</script>|<style.*?</style>|<!--.*?-->', '')
  Add-Markup $t
}
# 2) JavaScript (cadenas y plantillas)
Get-ChildItem (Join-Path $app 'assets\js') -Recurse -Filter *.js | Where-Object { $_.Name -ne 'tailwind.config.js' -and $_.DirectoryName -notmatch '\\i18n$' -and $_.Name -ne 'i18n.js' } | ForEach-Object {
  $t = [IO.File]::ReadAllText($_.FullName, [Text.Encoding]::UTF8)
  foreach ($s in [I18nScan]::Js($t)) {
    # Huecos de plantilla → {0}, {1}… renumerados por segmento
    $parts = [regex]::Split($s, $tagRe)
    foreach ($a in [regex]::Matches($s, $attrRe)) { $parts += $a.Groups[1].Value }
    foreach ($seg in $parts) { Add-Text (Set-Holes $seg) }
  }
}
$lines = [System.Collections.Generic.List[string]]::new()
foreach ($s in $set) { $lines.Add($s) }
[IO.File]::WriteAllLines((Join-Path $out 'source.txt'), $lines, (New-Object Text.UTF8Encoding $false))
"Textos: $($lines.Count) → tools/i18n/source.txt"
