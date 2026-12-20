# Vestra AI — genera assets/js/i18n/<idioma>.js desde tools/i18n/*.txt
# Cada línea: español || inglés || ruso || turco   (los datos variables se escriben {0}, {1}…)
# Avisa de las líneas cuyo texto en español ya no existe en la app (tools/i18n/source.txt, de extract-i18n.ps1).
# Uso: powershell -ExecutionPolicy Bypass -File tools\build-i18n.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $PSScriptRoot 'i18n'
$outDir = Join-Path $root 'vestra-app\assets\js\i18n'
New-Item -ItemType Directory -Force $outDir | Out-Null
$langs = @('en', 'ru', 'tr')

$source = @{}
$srcFile = Join-Path $dir 'source.txt'
if (Test-Path $srcFile) { Get-Content $srcFile -Encoding UTF8 | ForEach-Object { $source[$_] = $true } }

$words = @{}; $tpls = @{}
foreach ($l in $langs) { $words[$l] = [ordered]@{}; $tpls[$l] = [ordered]@{} }
$unknown = @(); $bad = @(); $n = 0

Get-ChildItem $dir -Filter '*.txt' | Where-Object { $_.Name -ne 'source.txt' } | Sort-Object Name | ForEach-Object {
  foreach ($line in (Get-Content $_.FullName -Encoding UTF8)) {
    if (-not $line.Trim() -or $line.StartsWith('#')) { continue }
    $p = $line -split ' \|\| '
    if ($p.Count -ne 4) { $bad += "$($_.Name): $line"; continue }
    $es = $p[0].Trim()
    if ($source.Count -and -not $source.ContainsKey($es)) { $unknown += $es }
    $isTpl = $es -match '\{\d+\}'
    for ($i = 0; $i -lt 3; $i++) {
      $t = $p[$i + 1].Trim()
      if ($isTpl) { $tpls[$langs[$i]][$es] = $t } else { $words[$langs[$i]][$es] = $t }
    }
    $n++
  }
}

function ConvertTo-JsString([string]$s) {
  $sb = New-Object Text.StringBuilder
  [void]$sb.Append('"')
  foreach ($c in $s.ToCharArray()) {
    switch ($c) {
      '"' { [void]$sb.Append('\"') } '\' { [void]$sb.Append('\\') }
      "`n" { [void]$sb.Append('\n') } "`r" { } "`t" { [void]$sb.Append('\t') }
      default { [void]$sb.Append($c) }
    }
  }
  [void]$sb.Append('"'); return $sb.ToString()
}
function ConvertTo-JsObject($map) {
  $rows = foreach ($k in $map.Keys) { '    ' + (ConvertTo-JsString $k) + ': ' + (ConvertTo-JsString $map[$k]) }
  return "{`n" + ($rows -join ",`n") + "`n  }"
}

foreach ($l in $langs) {
  $js = "/* Vestra AI — diccionario '$l'. GENERADO por tools/build-i18n.ps1 desde tools/i18n/*.txt: no editar a mano. */`n" +
        "Vestra.i18n.add('$l',`n  " + (ConvertTo-JsObject $words[$l]) + ",`n  " + (ConvertTo-JsObject $tpls[$l]) + ");`n"
  [IO.File]::WriteAllText((Join-Path $outDir "$l.js"), $js, (New-Object Text.UTF8Encoding $false))
}

"Traducciones: $n ($($words['en'].Count) textos + $($tpls['en'].Count) plantillas) -> assets/js/i18n/{en,ru,tr}.js"
if ($bad.Count) { "Líneas mal formadas:"; $bad | ForEach-Object { "  $_" } }
if ($unknown.Count) { "Textos que no están en source.txt (revisar):"; $unknown | ForEach-Object { "  $_" } }
if ($source.Count) {
  $missing = $source.Keys | Where-Object { -not $words['en'].Contains($_) -and -not $tpls['en'].Contains($_) }
  "Sin traducir: $(@($missing).Count) de $($source.Count) (incluye nombres, códigos y datos de ejemplo que no se traducen)"
}
