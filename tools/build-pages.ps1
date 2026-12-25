# Vestra AI — genera las páginas de vestra-app/ a partir de los diseños originales (carpetas */code.html).
# Conserva el marcado y las clases de cada pantalla; solo añade ids/contenedores para los datos dinámicos
# y envuelve cada pantalla con el layout compartido. Ejecutar desde la carpeta del proyecto:
#   powershell -ExecutionPolicy Bypass -File tools\build-pages.ps1
$ErrorActionPreference = 'Stop'
$base = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $base 'admin_maestro_dashboard_general'))) { $base = (Get-Location).Path }
$app = Join-Path $base 'vestra-app'
$utf8 = New-Object System.Text.UTF8Encoding($false)

# ---------------- Helpers de transformación ----------------
function Find-Index([string]$h, [string]$m, [int]$nth = 0) {
  $positions = @(); $p = 0
  while (($i = $h.IndexOf($m, $p, [StringComparison]::Ordinal)) -ge 0) { $positions += $i; $p = $i + 1 }
  if ($nth -eq 0) { if ($positions.Count -ne 1) { throw "Marcador encontrado $($positions.Count) veces: $m" }; return $positions[0] }
  if ($positions.Count -lt $nth) { throw "Marcador nth=$nth no existe: $m" }
  return $positions[$nth - 1]
}
function Get-TagName([string]$h, [int]$s) { return [regex]::Match($h.Substring($s, [Math]::Min(40, $h.Length - $s)), '^<([a-zA-Z0-9]+)').Groups[1].Value }
function Get-ElementRange([string]$h, [int]$s) {
  $tag = Get-TagName $h $s
  $openEnd = $h.IndexOf('>', $s)
  $re = [regex]"<(/?)$tag\b[^>]*>"
  $depth = 1; $p = $openEnd + 1
  while ($true) {
    $mm = $re.Match($h, $p)
    if (-not $mm.Success) { throw "Etiqueta sin cerrar: $tag" }
    if ($mm.Groups[1].Value -eq '/') { $depth-- } elseif (-not $mm.Value.EndsWith('/>')) { $depth++ }
    $p = $mm.Index + $mm.Length
    if ($depth -eq 0) { return @($s, $openEnd, $mm.Index, $p) }
  }
}
# Añade un atributo a la etiqueta <tag más cercana ANTES del marcador
function Add-Attr([string]$h, [string]$marker, [string]$tag, [string]$attr) {
  $i = Find-Index $h $marker
  $s = $h.LastIndexOf("<$tag", $i, [StringComparison]::Ordinal)
  if ($s -lt 0) { throw "No hay <$tag antes de: $marker" }
  $name = Get-TagName $h $s
  return $h.Insert($s + 1 + $name.Length, " $attr")
}
# Añade un atributo a la etiqueta <tag más cercana DESPUÉS del marcador
function Add-AttrAfter([string]$h, [string]$marker, [string]$tag, [string]$attr) {
  $i = Find-Index $h $marker
  $s = $h.IndexOf("<$tag", $i, [StringComparison]::Ordinal)
  $name = Get-TagName $h $s
  return $h.Insert($s + 1 + $name.Length, " $attr")
}
# Vacía el contenido de un elemento (lo rellenará JavaScript) y le asigna un id
function Empty-El([string]$h, [string]$marker, [string]$id) {
  $s = Find-Index $h $marker
  $r = Get-ElementRange $h $s
  $h = $h.Remove($r[1] + 1, $r[2] - $r[1] - 1).Insert($r[1] + 1, "`n")
  if ($id) { $name = Get-TagName $h $s; $h = $h.Insert($s + 1 + $name.Length, " id=`"$id`"") }
  return $h
}
function Remove-El([string]$h, [string]$marker) { $s = Find-Index $h $marker; $r = Get-ElementRange $h $s; return $h.Remove($s, $r[3] - $s) }
function Rep([string]$h, [string]$old, [string]$new) { [void](Find-Index $h $old); return $h.Replace($old, $new) }
function RegexRep([string]$h, [string]$pattern, [string]$replacement) {
  $c = [regex]::Matches($h, $pattern).Count
  if ($c -ne 1) { throw "Patrón encontrado $c veces: $pattern" }
  return [regex]::Replace($h, $pattern, $replacement)
}
function Append-Main([string]$h, [string]$extra) { $i = $h.LastIndexOf('</div>'); return $h.Insert($i, $extra + "`n      ") }

# ---------------- Fragmentos con las clases del design system ----------------
$CARD = 'bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline rounded-lg shadow-[0_1px_2px_rgba(17,24,39,0.03)]'
$TH = 'py-gutter-md px-gutter-lg font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted'
$BTNP = 'shrink-0 inline-flex items-center justify-center gap-gutter-sm px-gutter-base py-gutter-sm rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary hover:bg-primary-hover transition-colors duration-state-change'
$BTNS = 'shrink-0 inline-flex items-center justify-center gap-gutter-sm px-gutter-base py-gutter-sm rounded bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface border border-light-outline dark:border-dark-outline hover:bg-light-surface-secondary dark:hover:bg-dark-surface-subtle transition-colors duration-state-change'
$PILLS = 'inline-flex flex-wrap items-center gap-gutter-xs p-1 rounded bg-light-surface dark:bg-dark-surface border border-light-outline dark:border-dark-outline'
$H2 = 'font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface'
$MUTED = 'font-body text-body-sm text-light-on-surface-muted dark:text-dark-on-surface-muted'

function Btn([string]$id, [string]$icon, [string]$label, [bool]$primary = $true) {
  $cls = if ($primary) { $BTNP } else { $BTNS }
  $ic = if ($icon) { "<i data-lucide=`"$icon`" class=`"w-4 h-4 stroke-[1.75]`" aria-hidden=`"true`"></i>" } else { '' }
  return "<button id=`"$id`" type=`"button`" class=`"$cls`">$ic<span class=`"font-label text-label-lg`">$label</span></button>"
}
function SearchBox([string]$id, [string]$placeholder) {
  return "<div class=`"w-full sm:max-w-xs relative flex items-center`"><span aria-hidden=`"true`" class=`"absolute left-gutter-md text-light-on-surface-muted dark:text-dark-on-surface-muted pointer-events-none flex items-center`"><i data-lucide=`"search`" class=`"w-4 h-4 stroke-[1.75]`"></i></span><input id=`"$id`" type=`"search`" placeholder=`"$placeholder`" aria-label=`"$placeholder`" class=`"w-full rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface pl-9 pr-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-disabled dark:placeholder:text-dark-on-surface-disabled focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary transition-colors duration-state-change`"></div>"
}
function PageHeader([string]$root, [string]$crumb, [string]$title, [string]$desc, [string]$actions = '') {
  return @"
        <header class="flex flex-col md:flex-row md:items-end justify-between gap-gutter-lg">
          <div class="flex flex-col gap-gutter-xs">
            <div class="flex items-center gap-gutter-sm">
              <span class="font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted">$root</span>
              <span class="text-light-on-surface-disabled dark:text-dark-on-surface-disabled">/</span>
              <span class="font-label text-label-sm text-light-primary dark:text-dark-primary">$crumb</span>
            </div>
            <h1 class="font-headline text-display-lg-mobile lg:text-display-lg text-light-on-surface dark:text-dark-on-surface">$title</h1>
            <p class="font-body text-body-md text-light-on-surface-muted dark:text-dark-on-surface-muted max-w-prose text-pretty">$desc</p>
          </div>
          <div class="flex flex-wrap items-center gap-gutter-sm shrink-0">$actions</div>
        </header>
"@
}
# $cols: arreglo de "Etiqueta" | "Etiqueta|r" (alineado derecha) | "Etiqueta|r|sortKey"
function TableSection([string]$title, [string]$tbodyId, [string[]]$cols, [string]$toolbar = '', [string]$subtitle = '', [string]$sectionId = '') {
  $ths = ($cols | ForEach-Object {
      $p = $_.Split('|'); $right = if ($p.Count -gt 1 -and $p[1] -eq 'r') { ' text-right' } else { '' }
      $sort = if ($p.Count -gt 2 -and $p[2]) { " data-sort=`"$($p[2])`"" } else { '' }
      "<th scope=`"col`" class=`"$TH$right`"$sort>$($p[0])</th>" }) -join ''
  $sid = if ($sectionId) { " id=`"$sectionId`"" } else { '' }
  $sub = if ($subtitle) { "<p class=`"$MUTED`">$subtitle</p>" } else { '' }
  return @"
        <section$sid aria-label="$title" class="$CARD overflow-hidden">
          <div class="px-gutter-lg py-gutter-base border-b border-light-outline dark:border-dark-outline flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
            <div><h2 class="$H2">$title</h2>$sub</div>
            $toolbar
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead><tr class="border-b border-light-outline dark:border-dark-outline bg-light-surface-secondary dark:bg-dark-surface-subtle">$ths</tr></thead>
              <tbody id="$tbodyId" class="divide-y divide-light-outline dark:divide-dark-outline"></tbody>
            </table>
          </div>
        </section>
"@
}
function Kpis([string]$label) { return "        <section id=`"kpis`" aria-label=`"$label`" class=`"grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-lg items-stretch`"></section>" }
function NewMain([string]$inner) { return "<main class=`"flex-1 min-w-0 p-gutter-lg lg:p-gutter-xl`">`n      <div class=`"max-w-7xl mx-auto flex flex-col gap-gutter-xl`">`n$inner`n      </div>`n    </main>" }

# ---------------- Plantilla de página ----------------
$SCRIPTS = @(
  'core/config.js', 'core/i18n.js', 'core/utils.js', 'core/session.js',
  'adapters/supabase.js',
  'services/base.js', 'integrations/registry.js', 'services/auth.js', 'services/organization.js', 'services/agents.js',
  'services/conversations.js', 'services/contacts.js', 'services/appointments.js', 'services/knowledge.js', 'services/channels.js',
  'services/automations.js', 'services/subscriptions.js', 'services/analytics.js', 'services/notifications.js', 'services/admin.js',
  'components/ui.js', 'components/table.js', 'components/chart.js', 'components/layout.js'
)
# Servicios que solo usa una página (clave = data-page)
$EXTRA_SCRIPTS = @{ 'prospectos' = @('services/leads.js') }
function Wrap([string]$title, [string]$panel, [string]$page, [string]$main, [string]$pageJs) {
  $r = '../'
  $list = if ($EXTRA_SCRIPTS.ContainsKey($page)) { $SCRIPTS + $EXTRA_SCRIPTS[$page] } else { $SCRIPTS }
  $scripts = ($list | ForEach-Object { "  <script src=`"${r}assets/js/$_`"></script>" }) -join "`n"
  return @"
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>$title · Vestra AI</title>
  <script>try{if(localStorage.getItem('vestra:theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}</script>
  <script src="https://cdn.tailwindcss.com?plugins=forms,container-queries"></script>
  <script src="${r}assets/js/tailwind.config.js"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Manrope:wght@500;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="${r}assets/css/app.css">
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
</head>
<body class="bg-light-surface-secondary dark:bg-dark-surface-secondary text-light-on-surface dark:text-dark-on-surface font-body antialiased" data-panel="$panel" data-page="$page">
  <div id="app" class="min-h-screen flex flex-col">
    $main
  </div>

$scripts
  <script src="${r}assets/js/pages/$pageJs"></script>
</body>
</html>
"@
}
function Src([string]$folder) {
  $c = [IO.File]::ReadAllText((Join-Path $base "$folder\code.html"), $utf8)
  $m = $c.IndexOf('<main'); $e = $c.LastIndexOf('</main>') + 7
  $h = $c.Substring($m, $e - $m)
  $h = [regex]::Replace($h, ' data-design-text-token="[^"]*"', '')
  $h = [regex]::Replace($h, ' data-component-(id|type|variant)="[^"]*"', '')
  return $h
}
function Save([string]$rel, [string]$title, [string]$panel, [string]$page, [string]$main, [string]$js) {
  $out = Join-Path $app $rel
  # Vestra no usa n8n: se quitan los comentarios heredados del diseño de Stitch
  $html = (Wrap $title $panel $page $main $js) -replace '<!-- n8n ', '<!-- '
  [IO.File]::WriteAllText($out, $html, $utf8)
  Write-Host "OK  $rel"
}

# =====================================================================
# PANEL DEL CLIENTE
# =====================================================================
# Dashboard
$h = Src 'panel_del_cliente_dashboard_principal'
$h = Empty-El $h '<section aria-label="Indicadores clave"' 'kpis'
$h = Empty-El $h '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md px-gutter-base py-gutter-md rounded-md' 'status-banner'
$h = Add-Attr $h '>Nuevo agente IA</span>' 'button' 'id="new-agent-btn" data-href="cliente/agente.html"'
$h = Empty-El $h '<div class="w-full overflow-x-auto">' 'chart'
$h = Empty-El $h '<div class="flex flex-col divide-y divide-light-outline dark:divide-dark-outline">' 'ops-status'
$h = Add-Attr $h '>En línea</span>' 'span' 'id="ops-badge"'
$h = Rep $h 'href="#conocimiento"' 'href="conocimiento.html" id="kb-shortcut"'
$h = Add-Attr $h '>Ver todas</span>' 'button' 'data-href="cliente/conversaciones.html"'
$h = Empty-El $h '<tbody' 'recent-tbody'
$h = Rep $h 'tus agentes de WhatsApp, la resolución' 'tus agentes, la resolución'
$h = Rep $h 'atendidas por tus agentes de WhatsApp' 'atendidas por tus agentes'
Save 'cliente\dashboard.html' 'Dashboard' 'cliente' 'dashboard' $h 'cliente/dashboard.js'

# Agentes de IA
$h = Src 'panel_del_cliente_gesti_n_de_agentes_de_ia'
$h = Empty-El $h '<section aria-label="Listado de agentes"' 'agents-grid'
$h = Add-Attr $h 'aria-label="Filtrar por estado"' 'div' 'id="agent-filters"'
Save 'cliente\agentes.html' 'Agentes de IA' 'cliente' 'agentes' $h 'cliente/agentes.js'

# Crear / editar agente
$h = Src 'panel_del_cliente_crear_y_configurar_nuevo_agente_ia'
$h = Rep $h 'href="#agentes"' 'href="agentes.html"'
$h = Add-Attr $h 'Crear nuevo agente de IA</h1>' 'h1' 'id="page-title"'
$h = Add-Attr $h '>Crear y configurar</span>' 'span' 'id="crumb"'
$h = Add-Attr $h '>Guardar borrador</span>' 'button' 'id="save-draft-btn"'
$h = Rep $h '<button id="save-draft-btn"' ('<button id="delete-agent-btn" type="button" hidden class="shrink-0 inline-flex items-center justify-center gap-gutter-sm px-gutter-base py-gutter-sm rounded text-error hover:bg-error-soft transition-colors duration-state-change"><i data-lucide="trash-2" class="w-4 h-4 stroke-[1.75]" aria-hidden="true"></i><span class="font-label text-label-lg">Eliminar</span></button>' + "`n              " + '<button id="save-draft-btn"')
$h = Add-Attr $h 'Agente guardado y activado correctamente' 'span' 'id="save-banner-text"'
$h = Rep $h 'id="agent-name-input"' 'id="agent-name-input" name="name"'
$h = Add-Attr $h '<option selected>Cualificación de leads y agenda' 'select' 'id="agent-objective" name="objective"'
$h = Add-Attr $h '<option selected>+34 612 890 431 · Clínica' 'select' 'id="agent-channel" name="channel_id"'
$h = Add-Attr $h '2. Personalidad y comportamiento' 'section' 'id="personalidad"'
$h = Add-Attr $h 'Eres el asistente especialista' 'textarea' 'id="agent-prompt" name="system_prompt"'
$h = Rep $h 'id="welcome-input"' 'id="welcome-input" name="welcome"'
$h = Rep $h 'id="temp-slider"' 'id="temp-slider" name="temperature"'
$h = Empty-El $h '<div class="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">' 'agent-docs'
$h = Add-AttrAfter $h 'Derivar ante solicitud explícita de humano' 'input' 'id="rule-human"'
$h = Add-AttrAfter $h 'Detección de urgencia o dolor agudo' 'input' 'id="rule-urgency"'
$h = Rep $h 'Prioriza la alerta en el panel de conversaciones y notifica por n8n.' 'Prioriza la alerta en el panel de conversaciones y dispara la automatización de urgencias.'
$h = Empty-El $h '<div class="p-gutter-lg bg-light-surface-ivory dark:bg-dark-surface-ivory flex flex-col gap-gutter-md min-h-64">' 'sandbox-messages'
$h = Add-Attr $h 'placeholder="Escribe un mensaje de prueba..."' 'input' 'id="sandbox-input"'
$h = Add-Attr $h 'aria-label="Enviar prueba"' 'button' 'id="sandbox-send"'
$h = Add-Attr $h 'WhatsApp · Vista previa' 'span' 'id="preview-sub"'
$h = Add-Attr $h 'gpt-4o-mini / claude' 'span' 'id="summary-model"'
$h = Rep $h '>Webhook n8n</span>' '>Canal</span>'
$h = Rep $h '>Número de WhatsApp Business</span>' '>Canal (WhatsApp, Messenger o Instagram)</span>'
$h = Add-Attr $h '>Conectado</span>' 'span' 'id="summary-webhook"'
# La vista previa queda fija por debajo de la barra superior
$h = Rep $h 'xl:top-gutter-xl' 'xl:top-[132px]'
Save 'cliente\agente.html' 'Configurar agente' 'cliente' 'agente' $h 'cliente/agente.js'

# Conversaciones
$h = Src 'panel_del_cliente_conversaciones_de_whatsapp'
$h = Rep $h '14 atendidas por IA · 4 derivadas' '<span id="inbox-summary">—</span>'
$h = Empty-El $h '<aside class="xl:col-span-3 p-gutter-lg flex flex-col gap-gutter-lg">' 'contact-pane'
$h = Empty-El $h '<div class="flex flex-col divide-y divide-light-outline dark:divide-dark-outline">' 'thread-list'
$h = Rep $h '<div id="thread-list" class="flex flex-col' '<div id="thread-list" class="max-h-[70vh] overflow-y-auto v-scroll flex flex-col'
$h = Add-Attr $h 'placeholder="Buscar contacto o teléfono..."' 'input' 'id="conv-search"'
$h = Empty-El $h '<div class="flex items-center gap-gutter-xs">' 'conv-filters'
$h = Add-AttrAfter $h '<!-- Center Pane: Active Chat Thread (5 cols) -->' 'div' 'id="chat-pane"'
$h = Add-Attr $h 'Lucía Fernández</h2>' 'h2' 'id="chat-name"'
$h = Add-Attr $h '+34 678 441 920 · WhatsApp Cloud' 'span' 'id="chat-phone"'
$h = Empty-El $h '<div class="p-gutter-lg bg-light-surface-ivory dark:bg-dark-surface-ivory flex flex-col gap-gutter-md min-h-96">' 'chat-messages'
$h = Rep $h 'gap-gutter-md min-h-96">' 'gap-gutter-md min-h-96 max-h-[60vh] overflow-y-auto v-scroll">'
$h = Add-Attr $h 'placeholder="Escribe una respuesta manual como operador..."' 'input' 'id="chat-input"'
$h = Add-Attr $h '<span>Enviar</span>' 'button' 'id="chat-send"'
Save 'cliente\conversaciones.html' 'Conversaciones' 'cliente' 'conversaciones' $h 'cliente/conversaciones.js'

# Contactos y leads
$h = Src 'panel_del_cliente_contactos_y_leads'
$h = Add-Attr $h '>Exportar CSV</span>' 'button' 'id="export-csv"'
$h = RegexRep $h '(Exportar CSV</span>\s*</button>)' ('$1' + (Btn 'new-contact-btn' 'user-plus' 'Nuevo contacto'))
$h = Empty-El $h '<section class="grid grid-cols-1 sm:grid-cols-3 gap-gutter-lg items-stretch">' 'kpis'
$h = Add-Attr $h 'placeholder="Buscar por nombre o servicio..."' 'input' 'id="contact-search"'
$h = Empty-El $h '<div class="inline-flex flex-wrap items-center gap-gutter-xs p-1 rounded' 'stage-filters'
$h = Rep $h 'text-right">Valor est.</th>' 'text-right" data-sort="value">Valor est.</th>'
$h = Empty-El $h '<tbody' 'contacts-tbody'
$h = Rep $h 'cualificados automáticamente por tus agentes de WhatsApp,' 'cualificados automáticamente por tus agentes,'
Save 'cliente\contactos.html' 'Contactos y leads' 'cliente' 'contactos' $h 'cliente/contactos.js'

# Agenda de citas (pantalla nueva con los mismos componentes del diseño)
$m = (PageHeader 'Panel del Cliente' 'Agenda' 'Agenda de citas' 'Las citas que reservan tus agentes de IA y las que añade tu equipo. Solo tu negocio ve estos datos.' ((Btn 'export-appts' 'download' 'Exportar CSV' $false) + (Btn 'new-appt-btn' 'calendar-plus' 'Nueva cita'))) + "`n" +
  "        <section id=`"guide`" aria-label=`"Primeros pasos`"></section>`n" +
  (Kpis 'Indicadores de la agenda') + "`n" +
  "        <section aria-label=`"Semana`" class=`"$CARD overflow-hidden`"><div class=`"px-gutter-lg py-gutter-base border-b border-light-outline dark:border-dark-outline flex flex-col md:flex-row md:items-center justify-between gap-gutter-md`"><div><h2 class=`"$H2`">Vista semanal</h2><p id=`"week-label`" class=`"$MUTED`"></p></div><div class=`"flex items-center gap-gutter-sm`"><button id=`"week-prev`" type=`"button`" aria-label=`"Semana anterior`" class=`"$BTNS`"><i data-lucide=`"chevron-left`" class=`"w-4 h-4`"></i></button><button id=`"week-today`" type=`"button`" class=`"$BTNS`"><span class=`"font-label text-label-lg`">Hoy</span></button><button id=`"week-next`" type=`"button`" aria-label=`"Semana siguiente`" class=`"$BTNS`"><i data-lucide=`"chevron-right`" class=`"w-4 h-4`"></i></button></div></div><div id=`"week-grid`" class=`"grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 divide-y lg:divide-y-0 lg:divide-x divide-light-outline dark:divide-dark-outline`"></div></section>`n" +
  (TableSection 'Todas las citas' 'appts-tbody' @('Fecha y hora|l|starts_at', 'Cliente', 'Servicio', 'Origen', 'Estado', 'Precio|r|price', 'Acciones|r') ("<div class=`"flex flex-col sm:flex-row gap-gutter-sm`">" + (SearchBox 'appt-search' 'Buscar cliente, teléfono o servicio...') + "<div id=`"appt-filters`" class=`"$PILLS`"></div></div>"))
Save 'cliente\citas.html' 'Agenda de citas' 'cliente' 'citas' (NewMain $m) 'cliente/citas.js'

# Base de conocimiento
$h = Src 'panel_del_cliente_base_de_conocimiento'
$h = Add-Attr $h '>Subir documento</span>' 'button' 'id="upload-btn"'
$h = Add-Attr $h 'Arrastra archivos PDF, DOCX o TXT aquí' 'section' 'id="dropzone" role="button" tabindex="0" aria-label="Subir documentos"'
$h = Rep $h 'Arrastra archivos PDF, DOCX o TXT aquí' 'Arrastra archivos aquí o haz clic para seleccionarlos'
$h = Rep $h 'Indexación automática en memoria vectorial en menos de 15 segundos. Máximo 25 MB por archivo.' 'PDF, DOCX, TXT, MD o CSV · Máximo 25 MB por archivo. La indexación se activará al conectar el proveedor de IA.'
$h = Rep $h 'border-dashed border-light-outline-strong' 'border-dashed border-light-outline-strong cursor-pointer hover:border-light-primary dark:hover:border-dark-primary transition-colors duration-state-change'
$h = RegexRep $h '<h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Archivos indexados \(42\)</h2>' ("<div class=`"flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md`"><h2 class=`"$H2`">Documentos (<span id=`"docs-count`">0</span>)</h2>" + (SearchBox 'doc-search' 'Buscar documento...') + '</div>')
$h = Rep $h 'text-right">Tamaño</th>' "text-right`" data-sort=`"size`">Tamaño</th><th scope=`"col`" class=`"py-gutter-md px-gutter-base font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted text-right`">Acciones</th>"
$h = Empty-El $h '<tbody' 'docs-tbody'
Save 'cliente\conocimiento.html' 'Base de conocimiento' 'cliente' 'conocimiento' $h 'cliente/conocimiento.js'

# Canales WhatsApp (separado de automatizaciones)
$h = Src 'panel_del_cliente_canales_y_automatizaciones'
$h = Add-Attr $h 'Flujos de automatización (n8n)' 'section' 'id="flujos"'
$h = Remove-El $h '<section id="flujos"'
$h = Rep $h '>Canales y Automatizaciones</span>' '>Canales</span>'
$h = Rep $h 'WhatsApp y flujos n8n</h1>' 'Canales: WhatsApp, Messenger e Instagram</h1>'
$h = Rep $h 'Gestiona tus números oficiales de WhatsApp Cloud API y las automatizaciones conectadas con tu CRM y agenda.' 'Registra los canales de tu negocio (WhatsApp Business, Messenger e Instagram, según tu paquete) y asígnalos a tus agentes. La conexión con Meta se completa desde el servidor.'
$h = Add-Attr $h '>Conectar número</span>' 'button' 'id="connect-btn"'
$h = Rep $h '>Conectar número</span>' '>Añadir canal</span>'
$h = Empty-El $h '<div class="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg items-stretch">' 'channels-grid'
$h = Append-Main $h '<section id="integration-card"></section>'
$h = Rep $h 'Líneas de WhatsApp Business</h2>' 'Tus canales</h2>'
Save 'cliente\canales.html' 'Canales' 'cliente' 'canales' $h 'cliente/canales.js'

# Automatizaciones
$h = Src 'panel_del_cliente_canales_y_automatizaciones'
$h = Add-Attr $h 'Líneas de WhatsApp Business</h2>' 'section' 'id="canales"'
$h = Remove-El $h '<section id="canales"'
$h = Rep $h '>Canales y Automatizaciones</span>' '>Automatizaciones</span>'
$h = Rep $h 'WhatsApp y flujos n8n</h1>' 'Automatizaciones</h1>'
$h = Rep $h 'Gestiona tus números oficiales de WhatsApp Cloud API y las automatizaciones conectadas con tu CRM y agenda.' 'Define qué eventos de tus agentes deben disparar procesos externos (agenda, CRM, alertas). La ejecución se conectará con el motor de automatizaciones en una etapa posterior.'
$h = Add-Attr $h '>Conectar número</span>' 'button' 'id="new-flow-btn"'
$h = Rep $h '>Conectar número</span>' '>Nueva automatización</span>'
$h = Rep $h 'Flujos de automatización (n8n)</h2>' 'Automatizaciones configuradas</h2>'
$h = Rep $h '>Ejecuciones</th>' '>Webhook</th>'
$h = Rep $h 'text-right">Estado</th>' "text-right`">Estado</th><th scope=`"col`" class=`"py-gutter-md px-gutter-base font-label text-label-sm text-light-on-surface-muted dark:text-dark-on-surface-muted text-right`">Acciones</th>"
$h = Empty-El $h '<tbody' 'flows-tbody'
$h = Append-Main $h '<section id="integration-card"></section>'
Save 'cliente\automatizaciones.html' 'Automatizaciones' 'cliente' 'automatizaciones' $h 'cliente/automatizaciones.js'

# Estadísticas y consumo
$h = Src 'panel_del_cliente_estad_sticas_y_consumo'
$h = Empty-El $h '<section aria-label="Métricas de consumo"' 'kpis'
$h = Empty-El $h '<div class="w-full h-56 flex flex-col justify-end">' 'chart'
$h = Empty-El $h '<div class="flex flex-col gap-gutter-base">' 'quotas'
$h = Add-Attr $h 'Renovación el 01 Ene 2027' 'p ' 'id="renewal-note"'
$h = Add-Attr $h '>Auto-recarga desactivada</span>' 'span' 'id="autorecharge"'
$h = Rep $h 'href="#facturacion"' 'href="facturacion.html"'
$h = Rep $h '<div class="flex flex-wrap items-center gap-gutter-md shrink-0">' ('<div class="flex flex-wrap items-center gap-gutter-md shrink-0">' + (Btn 'export-report' 'download' 'Exportar CSV' $false))
$h = Empty-El $h '<tbody' 'agents-tbody'
$h = Rep $h 'por cada agente de WhatsApp.' 'por cada agente.'
Save 'cliente\estadisticas.html' 'Estadísticas y consumo' 'cliente' 'estadisticas' $h 'cliente/estadisticas.js'

# Plan y facturación
$h = Src 'panel_del_cliente_plan_y_facturaci_n'
$h = Rep $h '>Plan y Facturación</span>' '>Plan y Suscripción</span>'
$h = Add-Attr $h '>Cambiar de plan</span>' 'button' 'id="change-plan-btn"'
$h = Empty-El $h '<article class="lg:col-span-2' 'plan-card'
$h = Add-Attr $h 'Visa Corporate •••• 4829' 'span' 'id="card-label"'
$h = Add-Attr $h 'Expira 09/2029 · Facturación automática' 'span' 'id="card-exp"'
$h = Add-Attr $h 'NIF: B-84920143' 'span' 'id="billing-nif"'
$h = Add-Attr $h '>Actualizar</button>' 'button' 'id="update-card-btn"'
$h = Rep $h 'text-right">Importe</th>' "text-right`" data-sort=`"amount`">Importe</th><th scope=`"col`" class=`"$TH text-right`">Documento</th>"
$h = Empty-El $h '<tbody' 'invoices-tbody'
$h = Append-Main $h '<section id="usage-card" class="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-stretch"></section>'
Save 'cliente\facturacion.html' 'Plan y suscripción' 'cliente' 'facturacion' $h 'cliente/facturacion.js'

# Equipo y configuración
$h = Src 'panel_del_cliente_equipo_y_configuraci_n'
$h = Add-Attr $h '>Invitar miembro</span>' 'button' 'id="invite-btn"'
$h = Add-Attr $h '>Guardar cambios</button>' 'button' 'id="save-org-btn"'
$h = Rep $h 'Utiliza estas credenciales para conectar tu CRM externo o tus flujos privados de n8n.' 'Claves para conectar tu CRM o sistemas externos con la API de Vestra. El secreto completo solo se muestra una vez, al crearla.'
$h = Empty-El $h '<div class="flex flex-col gap-gutter-md">' 'api-keys'
$h = Rep $h 'text-right">Último acceso</th>' "text-right`">Último acceso</th><th scope=`"col`" class=`"$TH text-right`">Acciones</th>"
$h = Empty-El $h '<tbody' 'team-tbody'
$h = Append-Main $h '<section id="integrations" aria-label="Integraciones"></section>'
Save 'cliente\configuracion.html' 'Configuración' 'cliente' 'configuracion' $h 'cliente/configuracion.js'

# =====================================================================
# PANEL DE ADMINISTRACIÓN MAESTRA
# =====================================================================
# Dashboard general
$h = Src 'admin_maestro_dashboard_general'
$h = Add-Attr $h '>Alta de cliente</span>' 'button' 'id="new-org-btn"'
$h = Empty-El $h '<section aria-label="Indicadores ejecutivos"' 'kpis'
$h = Empty-El $h '<div class="w-full h-52 flex flex-col justify-end">' 'chart'
$h = Rep $h 'Servicios críticos en tiempo real</p>' 'Estado de las integraciones de la plataforma</p>'
$h = Empty-El $h '<div class="flex flex-col gap-gutter-md">' 'infra'
$h = RegexRep $h '(Empresas multi-sector con mayor actividad en los últimos 30 días</p>\s*</div>)' ('$1<button type="button" data-href="admin/clientes.html" class="shrink-0 px-gutter-md py-1.5 rounded border border-light-outline dark:border-dark-outline font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-light-primary transition-colors duration-state-change">Ver todos</button>')
$h = Empty-El $h '<tbody' 'top-tbody'
$h = Rep $h 'volumen agregado de mensajería en WhatsApp' 'volumen agregado de mensajes en todos los canales'
Save 'admin\dashboard.html' 'Dashboard general' 'admin' 'dashboard' $h 'admin/dashboard.js'

# Clientes
$h = Src 'admin_maestro_gesti_n_de_clientes'
$h = Rep $h '>Gestión de clientes</span>' '>Clientes</span>'
$h = Add-Attr $h '>Nueva empresa</span>' 'button' 'id="new-org-btn"'
$h = Empty-El $h '<div class="flex flex-wrap items-center gap-gutter-sm" role="group"' 'plan-filters'
$h = Rep $h 'text-right">MRR</th>' 'text-right" data-sort="mrr">MRR</th>'
$h = Empty-El $h '<tbody id="clients-tbody"' ''
$h = Rep $h 'líneas de WhatsApp conectadas' 'canales conectados'
$h = Rep $h '>Canales WA</th>' '>Canales</th>'
Save 'admin\clientes.html' 'Clientes' 'admin' 'clientes' $h 'admin/clientes.js'

# Detalle de empresa
$h = Src 'admin_maestro_detalle_de_empresa'
$h = Empty-El $h '<header class="flex flex-col md:flex-row md:items-end justify-between gap-gutter-lg">' 'org-header'
$h = Empty-El $h '<section aria-label="Métricas de la empresa"' 'kpis'
$h = Empty-El $h '<section class="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-stretch">' 'org-assets'
$h = Append-Main $h '<section id="org-extra" class="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-stretch"></section>'
Save 'admin\empresa.html' 'Detalle de empresa' 'admin' 'empresa' $h 'admin/empresa.js'

# Planes
$h = Src 'admin_maestro_planes_y_suscripciones'
$h = Rep $h '>Planes y suscripciones</span>' '>Planes</span>'
$h = Add-Attr $h '>Crear nuevo plan</span>' 'button' 'id="new-plan-btn"'
$h = Empty-El $h '<section aria-label="Niveles de suscripción"' 'plans-grid'
$h = Empty-El $h '<tbody' 'events-tbody'
Save 'admin\planes.html' 'Planes' 'admin' 'planes' $h 'admin/planes.js'

# Consumo de IA
$h = Src 'admin_maestro_consumo_global_y_rentabilidad'
$h = Rep $h '>Consumo y rentabilidad</span>' '>Consumo de IA</span>'
$h = Rep $h 'Economía IA y márgenes</h1>' 'Consumo de IA</h1>'
$h = Rep $h 'Controla el gasto agregado en proveedores LLM, tarifas de Meta Cloud API y el margen neto por modelo.' 'Volumen real de mensajes y tokens por organización y por modelo, registrado por el servidor.'
$h = Empty-El $h '<section aria-label="Métricas de costos y margen"' 'kpis'
$h = Rep $h 'Desglose por modelo y proveedor</h2>' 'Uso real por modelo (30 días)</h2>'
$h = Rep $h '>Modelo</th>' '>Tipo de modelo</th>'
$h = Rep $h '>Proveedor</th>' '>Uso principal</th>'
$h = Empty-El $h '<tbody' 'models-tbody'
$h = Append-Main $h (TableSection 'Consumo por organización' 'usage-tbody' @('Empresa', 'Plan', 'Mensajes|r|messages', 'Uso de cuota|r|usagePct', 'Tokens est.|r|tokens') (SearchBox 'usage-search' 'Buscar empresa...'))
Save 'admin\consumo.html' 'Consumo de IA' 'admin' 'consumo' $h 'admin/consumo.js'

# Costos y márgenes
$h = Src 'admin_maestro_consumo_global_y_rentabilidad'
$h = Rep $h '>Consumo y rentabilidad</span>' '>Costos y márgenes</span>'
$h = Rep $h 'Economía IA y márgenes</h1>' 'Costos y márgenes</h1>'
$h = Rep $h 'Controla el gasto agregado en proveedores LLM, tarifas de Meta Cloud API y el margen neto por modelo.' 'Costos directos de IA y de Meta frente a ingresos, por modelo y por cliente. El uso de OpenAI es real; el costo por cliente se estima con tarifas de referencia.'
$h = Empty-El $h '<section aria-label="Métricas de costos y margen"' 'kpis'
$h = Rep $h 'Desglose por modelo y proveedor</h2>' 'Uso y costo real por modelo (30 días)</h2>'
$h = Rep $h '>Modelo</th>' '>Tipo de modelo</th>'
$h = Rep $h '>Proveedor</th>' '>Uso principal</th>'
$h = Rep $h '>Participación</th>' '>% del costo</th>'
$h = Empty-El $h '<tbody' 'models-tbody'
$h = Append-Main $h (TableSection 'Rentabilidad por cliente' 'margins-tbody' @('Empresa', 'Plan', 'MRR|r|mrr', 'Costo IA + Meta|r|cost', 'Margen neto|r|margin', 'Margen %|r|marginPct') (SearchBox 'margin-search' 'Buscar empresa...') 'Ordena por columna para detectar cuentas con margen bajo')
Save 'admin\costos.html' 'Costos y márgenes' 'admin' 'costos' $h 'admin/costos.js'

# Soporte
$h = Src 'admin_maestro_soporte_y_auditor_a'
$h = Add-Attr $h 'Registro de auditoría del sistema' 'section' 'id="audit-section"'
$h = Remove-El $h '<section id="audit-section"'
$h = Rep $h '>Soporte y auditoría</span>' '>Soporte y tickets</span>'
$h = Rep $h 'Soporte técnico y registro de auditoría</h1>' 'Soporte técnico</h1>'
$h = Rep $h 'Atiende incidencias prioritarias de clientes y revisa el historial inmutable de acciones administrativas.' 'Atiende incidencias de clientes con control de prioridad, responsable y tiempo de respuesta (SLA).'
$h = Rep $h '</header>' ((Btn 'new-ticket-btn' 'plus' 'Nuevo ticket') + '</header>')
$h = Rep $h '>Tickets prioritarios abiertos (4)</h2>' ">Tickets de soporte (<span id=`"tickets-count`">0</span>)</h2><div id=`"ticket-filters`" class=`"$PILLS`"></div>"
$h = Rep $h 'flex items-center justify-between">' 'flex flex-wrap items-center justify-between gap-gutter-md">'
$h = Rep $h '>Prioridad</th>' ">Prioridad</th><th scope=`"col`" class=`"$TH`">Estado</th>"
$h = Empty-El $h '<tbody' 'tickets-tbody'
Save 'admin\soporte.html' 'Soporte' 'admin' 'soporte' $h 'admin/soporte.js'

# Auditoría
$h = Src 'admin_maestro_soporte_y_auditor_a'
$h = Add-Attr $h 'Tickets prioritarios abiertos (4)' 'section' 'id="tickets-section"'
$h = Remove-El $h '<section id="tickets-section"'
$h = Rep $h '>Soporte y auditoría</span>' '>Auditoría</span>'
$h = Rep $h 'Soporte técnico y registro de auditoría</h1>' 'Registro de auditoría</h1>'
$h = Rep $h 'Atiende incidencias prioritarias de clientes y revisa el historial inmutable de acciones administrativas.' 'Historial de acciones administrativas y de clientes: cambios de plan, cuotas, accesos en modo soporte, altas y bajas. En producción será de solo inserción (inmutable).'
$h = Rep $h '</header>' ((Btn 'export-audit' 'download' 'Exportar CSV' $false) + '</header>')
$h = Rep $h '<section aria-label="Registro de auditoría"' ("<section class=`"flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-base`">" + (SearchBox 'audit-search' 'Buscar acción, operador o recurso...') + "<div id=`"audit-filters`" class=`"$PILLS`"></div></section>`n        <section aria-label=`"Registro de auditoría`"")
$h = Rep $h '>Recurso</th>' ">Recurso</th><th scope=`"col`" class=`"$TH`">Empresa</th>"
$h = Empty-El $h '<tbody' 'audit-tbody'
Save 'admin\auditoria.html' 'Auditoría' 'admin' 'auditoria' $h 'admin/auditoria.js'

# ---- Pantallas nuevas del panel maestro (mismos componentes del diseño) ----
$m = (PageHeader 'Master Admin' 'Agentes' 'Agentes desplegados' 'Todos los agentes de IA de todas las organizaciones: estado, volumen y rendimiento.') + "`n" + (Kpis 'Indicadores de agentes') + "`n" +
  "        <section class=`"flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-base`">$(SearchBox 'agent-search' 'Buscar agente o empresa...')<div class=`"flex flex-wrap items-center gap-gutter-sm`"><select id=`"org-filter`" aria-label=`"Filtrar por empresa`" class=`"rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-gutter-md py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface`"></select><div id=`"status-filters`" class=`"$PILLS`"></div></div></section>`n" +
  (TableSection 'Listado global de agentes' 'agents-tbody' @('Agente', 'Empresa', 'Estado', 'Mensajes|r|messages', 'Resolución|r|resolution', 'Latencia|r|latency', 'Acciones|r'))
Save 'admin\agentes.html' 'Agentes' 'admin' 'agentes' (NewMain $m) 'admin/agentes.js'

$m = (PageHeader 'Master Admin' 'Canales e integraciones' 'Canales e integraciones' 'Canales (WhatsApp, Messenger e Instagram) de cada organización y estado de las integraciones de la plataforma.') + "`n" + (Kpis 'Indicadores de canales') + "`n" +
  "        <section aria-label=`"Integraciones`" class=`"flex flex-col gap-gutter-base`"><h2 class=`"$H2`">Integraciones de la plataforma</h2><div id=`"integrations`" class=`"grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter-lg items-stretch`"></div></section>`n" +
  (TableSection 'Canales registrados' 'lines-tbody' @('Número o cuenta', 'Empresa', 'Uso', 'Agentes|r', 'Estado|r') ("<div class=`"flex flex-col sm:flex-row gap-gutter-sm`">" + (SearchBox 'line-search' 'Buscar número o empresa...') + "<div id=`"line-filters`" class=`"$PILLS`"></div></div>"))
Save 'admin\canales.html' 'Canales e integraciones' 'admin' 'canales' (NewMain $m) 'admin/canales.js'

$m = (PageHeader 'Master Admin' 'Suscripciones' 'Suscripciones' 'Estado de la suscripción de cada organización: plan, renovación, consumo de cuota y movimientos recientes.' (Btn 'export-subs' 'download' 'Exportar CSV' $false)) + "`n" + (Kpis 'Indicadores de suscripción') + "`n" +
  (TableSection 'Suscripciones activas' 'subs-tbody' @('Empresa', 'Plan', 'Estado', 'Renovación', 'Uso de cuota|r|usagePct', 'MRR|r|mrr', 'Acciones|r') ("<div class=`"flex flex-col sm:flex-row gap-gutter-sm`">" + (SearchBox 'sub-search' 'Buscar empresa...') + "<div id=`"sub-filters`" class=`"$PILLS`"></div></div>")) + "`n" +
  (TableSection 'Movimientos de suscripción' 'events-tbody' @('Empresa', 'Movimiento', 'Fecha', 'Impacto MRR|r'))
Save 'admin\suscripciones.html' 'Suscripciones' 'admin' 'suscripciones' (NewMain $m) 'admin/suscripciones.js'

$m = (PageHeader 'Master Admin' 'Pagos' 'Pagos y facturas' 'Facturas emitidas a las organizaciones y su estado de cobro. Los cobros automáticos se activarán al conectar la pasarela de pagos.' (Btn 'export-payments' 'download' 'Exportar CSV' $false)) + "`n" + (Kpis 'Indicadores de cobro') + "`n" +
  "        <section id=`"gateway-banner`"></section>`n" +
  (TableSection 'Facturas' 'payments-tbody' @('Factura', 'Empresa', 'Fecha', 'Concepto', 'Estado', 'Importe|r|amount', 'Acciones|r') ("<div class=`"flex flex-col sm:flex-row gap-gutter-sm`">" + (SearchBox 'payment-search' 'Buscar factura o empresa...') + "<div id=`"payment-filters`" class=`"$PILLS`"></div></div>"))
Save 'admin\pagos.html' 'Pagos' 'admin' 'pagos' (NewMain $m) 'admin/pagos.js'

$m = (PageHeader 'Master Admin' 'Equipo administrativo' 'Equipo administrativo' 'Personas con acceso a la consola maestra y su nivel de permisos.' (Btn 'invite-admin-btn' 'user-plus' 'Invitar administrador')) + "`n" +
  (TableSection 'Miembros del equipo' 'team-tbody' @('Miembro', 'Rol', 'Estado', 'Último acceso|r', 'Acciones|r')) + "`n" +
  "        <section id=`"roles-card`" class=`"$CARD p-gutter-lg flex flex-col gap-gutter-base`"></section>"
Save 'admin\equipo.html' 'Equipo administrativo' 'admin' 'equipo' (NewMain $m) 'admin/equipo.js'

$m = (PageHeader 'Master Admin' 'Configuración global' 'Configuración global' 'Parámetros generales de la plataforma, valores por defecto para nuevas organizaciones y estado de integraciones.') + "`n" +
  "        <section class=`"grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start`"><form id=`"settings-form`" novalidate class=`"lg:col-span-2 $CARD p-gutter-lg flex flex-col gap-gutter-lg`"></form><aside id=`"settings-side`" class=`"flex flex-col gap-gutter-lg`"></aside></section>`n" +
  "        <section aria-label=`"Integraciones`" class=`"flex flex-col gap-gutter-base`"><h2 class=`"$H2`">Integraciones</h2><div id=`"integrations`" class=`"grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter-lg items-stretch`"></div></section>"
Save 'admin\configuracion.html' 'Configuración global' 'admin' 'configuracion' (NewMain $m) 'admin/configuracion.js'

$SEL = 'max-w-full rounded border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-gutter-md py-1.5 pr-8 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface'
$m = (PageHeader 'Master Admin' 'Buscar clientes' 'Buscar clientes' 'Encuentra negocios en Google Maps, mira quién tiene página web y quién no, y decide a quién ofrecerle Vestra. Todo queda guardado en tu base de datos.' ((Btn 'export-leads' 'download' 'Exportar CSV' $false) + (Btn 'new-search-btn' 'search' 'Nueva búsqueda'))) + "`n" +
  "        <p id=`"apify-usage`" hidden class=`"$MUTED`"></p>`n        <section id=`"setup`" hidden aria-label=`"Conexión con Apify`"></section>`n        <section id=`"activity`" hidden aria-live=`"polite`" class=`"flex flex-col gap-gutter-base`"></section>`n" +
  (Kpis 'Indicadores de posibles clientes') + "`n" +
  "        <section id=`"breakdown`" hidden aria-label=`"Resumen de negocios`" class=`"grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-stretch`"></section>`n" +
  "        <section id=`"lead-toolbar`" class=`"scroll-mt-24 flex flex-col gap-gutter-md`"><div class=`"flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-base`">$(SearchBox 'lead-search' 'Buscar negocio, zona o teléfono...')<div id=`"potential-filters`" class=`"$PILLS`"></div></div>" +
  "<div class=`"flex flex-wrap items-center gap-gutter-sm`"><select id=`"web-filter`" aria-label=`"Filtrar por página web`" class=`"$SEL`"></select><select id=`"stage-filter`" aria-label=`"Filtrar por etapa`" class=`"$SEL`"></select><select id=`"search-filter`" aria-label=`"Filtrar por búsqueda`" class=`"$SEL`"></select><select id=`"extra-filter`" aria-label=`"Más filtros`" class=`"$SEL`"></select></div></section>`n" +
  (TableSection 'Posibles clientes' 'leads-tbody' @('Negocio', 'Potencial||rank', 'Valoración||rating', 'Página web', 'Teléfono', 'Zona', 'Etapa|r') '' 'Pulsa un negocio para ver el análisis, el mensaje sugerido y sus datos') + "`n" +
  (TableSection 'Historial de búsquedas' 'searches-tbody' @('Búsqueda', 'Estado', 'Encontrados|r', 'Nuevos|r', 'Costo (USD)|r', 'Fecha', 'Acciones|r'))
Save 'admin\prospectos.html' 'Buscar clientes' 'admin' 'prospectos' (NewMain $m) 'admin/prospectos.js'

Write-Host 'Páginas generadas.'
