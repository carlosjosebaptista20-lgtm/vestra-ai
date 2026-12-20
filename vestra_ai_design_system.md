---
name: "Vestra AI — Luxury Tech SaaS"
description: "Sistema de diseño empresarial para plataforma SaaS de agentes de IA en WhatsApp: estética minimalista, violeta profundo, tipografía Manrope + Inter + JetBrains Mono y modo claro/oscuro."
---

## Overview

**Vestra AI** encarna el concepto **LUXURY TECH SAAS — INTELLIGENT BUSINESS AUTOMATION**. Diseñada para empresas exigentes y administradores de infraestructura de IA conversacional, la interfaz combina la precisión operativa de herramientas de primer nivel con una sobriedad visual ejecutiva.

El sistema prioriza el orden, el espacio en blanco generoso, la legibilidad extrema y la jerarquía tipográfica sobre cualquier adorno innecesario. Cada superficie, borde y estado interactivo transmite exclusividad, confianza tecnológica y control absoluto, tanto en el **Panel del Cliente** como en el **Panel de Administración Maestra**.

## Colors

La paleta equilibra un **violeta profundo (`#6555D9`)** como identificador de marca con la profundidad del **azul noche (`#111827`)** y superficies luminosas en blanco puro, marfil cálido y gris sutil. El color se utiliza con moderación: el violeta señala la acción principal y el estado activo, mientras que el verde esmeralda (`#16A085`) y el azul tecnológico (`#496BCE`) comunican estados operativos y métricas sin saturar la vista.

En **modo oscuro**, las superficies adoptan tonos carbón profundos derivados del azul noche (evitando el negro puro `#000000`) para garantizar un contraste óptimo y eliminar halos visuales.

```yaml
colors:
  violeta-profundo: "#6555D9"
  azul-noche: "#111827"
  lavanda: "#A99AF5"
  azul-tecnologico: "#496BCE"
  verde-estado: "#16A085"
  primary-soft: "#F3EEFF"
  primary-hover: "#5949CD"
  success-text: "#006B58"
  success-soft: "#E6F6F3"
  warning: "#D97706"
  warning-soft: "#FEF3C7"
  error: "#BA1A1A"
  error-soft: "#FFEDEA"
  light:
    primary: "#6555D9"
    on-primary: "#FFFFFF"
    primary-container: "#F3EEFF"
    on-primary-container: "#29009F"
    secondary: "#111827"
    on-secondary: "#FFFFFF"
    tertiary: "#496BCE"
    on-tertiary: "#FFFFFF"
    surface: "#FFFFFF"
    surface-ivory: "#F7F6F2"
    surface-subtle: "#F3F4F6"
    surface-secondary: "#FAFAFC"
    on-surface: "#171923"
    on-surface-muted: "#697386"
    on-surface-disabled: "#A0A6B2"
    outline: "#E7E8ED"
    outline-strong: "#D1D5DB"
  dark:
    primary: "#A99AF5"
    on-primary: "#170065"
    primary-container: "#29009F"
    on-primary-container: "#E4DFFF"
    secondary: "#C0C6DB"
    on-secondary: "#141B2B"
    tertiary: "#8DA8FF"
    on-tertiary: "#00174C"
    surface: "#14161F"
    surface-ivory: "#1B1E29"
    surface-subtle: "#222634"
    surface-secondary: "#181B25"
    on-surface: "#F3F4F6"
    on-surface-muted: "#9CA3AF"
    on-surface-disabled: "#6B7280"
    outline: "#2A2E3D"
    outline-strong: "#383D50"
```

## Typography

La jerarquía tipográfica combina tres familias complementarias:
- **Manrope** para títulos principales, encabezados de sección y cifras KPI destacadas.
- **Inter** para cuerpo de texto, formularios, navegación, tablas y controles de interfaz.
- **JetBrains Mono** para identificadores técnicos, números de teléfono, tokens de consumo, latencias y métricas tabulares.

Se emplean pesos equilibrados (400, 500, 600), evitando negritas pesadas (700+) para preservar la ligereza editorial. Todas las cifras métricas y columnas numéricas aplican `tabular-nums`.

Icons: Lucide

```yaml
typography:
  display-lg:
    fontFamily: "Manrope"
    fontSize: 34px
    fontWeight: 600
    lineHeight: 42px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Manrope"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Manrope"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Manrope"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.2px
  title-sm:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: -0.1px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  mono-md:
    fontFamily: "JetBrains Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

El diseño prioriza escritorio con una resolución de referencia de **1440 × 900 px**. La estructura base consta de una **barra lateral fija de 250 px** (`w-[250px]`) y un área principal fluida con margen interior generoso (`32px` en escritorio, `20px` en tablet/móvil) y ancho máximo de contenido de `1280px` centrado cuando el viewport supera esa medida.

La escala de espaciado se rige por múltiplos estrictos de **4 px y 8 px**. Los KPI se organizan en cuadrículas de máximo 3 o 4 tarjetas por fila para evitar saturación visual, dejando amplio aire entre secciones. En dispositivos móviles (< 768 px), la barra lateral se oculta tras un botón de menú en la barra superior y las cuadrículas colapsan a una columna.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-base: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  sidebar: 250px
```

## Elevation & Depth

La profundidad se construye mediante **bordes sutiles de 1 px (`#E7E8ED`)** y contraste tonal entre el fondo secundario de la aplicación (`#FAFAFC` o `#F7F6F2`) y las tarjetas en blanco puro (`#FFFFFF`).

Las sombras son prácticamente imperceptibles (`0 1px 2px rgba(17, 24, 39, 0.03)`), reservadas únicamente para tarjetas elevadas, menús desplegables y modales (`0 8px 24px rgba(17, 24, 39, 0.06)`). No se utilizan sombras difusas pesadas ni efectos de neón.

## Shapes

La geometría es limpia y arquitectónica. Los elementos interactivos pequeños (botones, campos de formulario) emplean radios entre **8 px y 12 px**, mientras que los contenedores y tarjetas principales utilizan radios de **12 px a 16 px**. Las etiquetas de estado y avatares utilizan radios completos (`9999px`).

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Las transiciones son rápidas, precisas y discretas. Los cambios de estado en botones, filas de tabla y enlaces laterales responden en `120ms`, mientras que la apertura de modales o paneles contextuales se resuelve en `200ms` con desaceleración suave. Nada rebota ni gira de forma decorativa.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tono de voz:** Directo, ejecutivo, preciso y confiable. Sin exageraciones ni tecnicismos innecesarios.
- **Idioma y capitalización:** Español neutro empresarial. Uso de mayúscula inicial solo en la primera palabra de títulos, botones y pestañas (sentence case).
- **Terminología consistente:** *Agente de IA* (no bot), *Conversación* (no chat), *Espacio de trabajo* o *Negocio* (no tenant), *Consumo* (no gasto).
- **Acciones:** Verbos claros orientados a resultado (*Crear agente*, *Exportar reporte*, *Conectar WhatsApp*).
- **Datos:** Números con formato claro y alineación tabular (`tabular-nums`), fechas relativas o ISO cortas, y ejemplos realistas de restaurantes, clínicas, inmobiliarias, tiendas online y servicios profesionales.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`

## Do's and Don'ts

- **Hacer:** Usar exclusivamente Lucide Icons con grosor de trazo uniforme (`stroke-width="1.75"`).
- **Hacer:** Mantener espacio en blanco generoso y limitar las filas de KPI a un máximo de 4 tarjetas.
- **Hacer:** Emparejar siempre superficies con su token de texto correspondiente (`on-surface`, `on-primary`).
- **Evitar:** Gradientes excesivos o decorativos, colores fluorescentes y sombras exageradas.
- **Evitar:** Tarjetas anidadas innecesarias, negritas pesadas (700+) o interfaces saturadas.
- **Evitar:** Mezclar estilos de iconos o usar emojis como iconos de interfaz.
