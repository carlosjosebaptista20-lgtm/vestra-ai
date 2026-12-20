# Servidor estático mínimo para probar vestra-app en http://127.0.0.1:5173 (sin Node ni Python).
#   powershell -ExecutionPolicy Bypass -File tools\serve.ps1 [-Port 5173]
param([int]$Port = 5173)
$root = Join-Path (Split-Path -Parent $PSScriptRoot) 'vestra-app'
$root = (Resolve-Path $root).Path
$mime = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.ico' = 'image/x-icon'; '.md' = 'text/plain; charset=utf-8' }
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Start()
Write-Host "Vestra AI en http://127.0.0.1:$Port/  (Ctrl+C para detener)"
try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $res = $ctx.Response
    try {      $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))
      if ($path -eq '' -or $path.EndsWith('/')) { $path += 'index.html' }
      $file = [IO.Path]::GetFullPath((Join-Path $root $path))
      if ($file.StartsWith($root) -and (Test-Path $file -PathType Leaf)) {
        $bytes = [IO.File]::ReadAllBytes($file)
        $ext = [IO.Path]::GetExtension($file).ToLower()
        $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
        $res.Headers.Add('Cache-Control', 'no-store')
        $res.OutputStream.Write($bytes, 0, $bytes.Length)
      } else { $res.StatusCode = 404 }
    } catch {
      # El navegador cerró la conexión a mitad de respuesta (recarga/navegación): se ignora y se sigue sirviendo.
    } finally {
      try { $res.Close() } catch { }
    }
  }
} finally { $listener.Stop() }
