---
name: PSD Body worn camera Precision Plate
description: A calm operational workspace built from a graphite command rail, compact neutral plates, and logo-derived PSD navy actions.
colors:
  brand-primary: "oklch(0.44 0.115 249)"
  brand-primary-dark: "oklch(0.54 0.12 249)"
  brand-link: "oklch(0.43 0.115 249)"
  brand-link-dark: "oklch(0.76 0.095 249)"
  brand-accent: "oklch(0.676 0.194 43)"
  focus-ring: "oklch(0.6 0.13 249)"
  focus-ring-dark: "oklch(0.74 0.12 249)"
  canvas: "oklch(0.985 0.004 255)"
  canvas-dark: "oklch(0.13 0.025 258)"
  surface: "oklch(0.995 0.003 255)"
  surface-dark: "oklch(0.17 0.028 258)"
  surface-raised: "oklch(0.955 0.012 255)"
  surface-raised-dark: "oklch(0.22 0.035 258)"
  text-primary: "oklch(0.2 0.03 258)"
  text-primary-dark: "oklch(0.94 0.012 255)"
  text-secondary: "oklch(0.46 0.03 255)"
  text-secondary-dark: "oklch(0.72 0.025 255)"
  text-placeholder: "oklch(0.53 0.025 255)"
  text-placeholder-dark: "oklch(0.62 0.025 255)"
  hairline: "oklch(0.89 0.014 255)"
  hairline-dark: "oklch(0.3 0.035 258)"
  control-border: "oklch(0.64 0.025 255)"
  control-border-dark: "oklch(0.54 0.03 258)"
  graphite-rail: "oklch(0.21 0.042 249)"
  graphite-rail-dark: "oklch(0.15 0.03 249)"
  graphite-foreground: "oklch(0.82 0.02 255)"
  sidebar-active: "oklch(0.3 0.02 258)"
  sidebar-active-dark: "oklch(0.26 0.02 258)"
  sidebar-active-foreground: "oklch(0.99 0 0)"
  success: "oklch(0.5 0.14 148)"
  warning: "oklch(0.73 0.16 82)"
  danger: "oklch(0.54 0.2 27)"
  info: "oklch(0.5 0.16 246)"
  unknown: "oklch(0.58 0.03 255)"
typography:
  display:
    fontFamily: "Noto Sans Thai Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "28px"
    lineHeight: "36px"
  heading:
    fontFamily: "Noto Sans Thai Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "22px"
    lineHeight: "28px"
  title:
    fontFamily: "Noto Sans Thai Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    lineHeight: "24px"
  body:
    fontFamily: "Noto Sans Thai Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    lineHeight: "24px"
  label:
    fontFamily: "Noto Sans Thai Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    lineHeight: "20px"
  caption:
    fontFamily: "Noto Sans Thai Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    lineHeight: "18px"
rounded:
  small: "4px"
  medium: "6px"
  control: "8px"
  panel: "12px"
  large: "16px"
spacing:
  inline: "8px"
  control: "12px"
  panel: "16px"
  section: "24px"
  page: "24px"
  page-compact-mobile: "16px"
  page-compact-tablet: "20px"
  page-compact-wide: "24px"
touchTargets:
  coarse: "44px"
  fine-dense: "36-40px"
  adjacent-gap: "4-8px"
components:
  navigation-active:
    textColor: "{colors.sidebar-active-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.medium}"
    padding: "0 8px"
    height: "40px"
  application-header:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    height: "56px"
    padding: "0 20px"
  summary-plate:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.panel}"
    padding: "16px per metric"
  data-panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.panel}"
    padding: "16px"
  segmented-selected:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.medium}"
    padding: "6px 12px"
    height: "44px"
  form-control:
    typography-fine: "14px/20px"
    typography-coarse: "16px/24px"
    height: "36px fine pointer, 44px coarse pointer"
    horizontal-padding: "12px"
    rounded: "{rounded.control}"
  operational-table:
    header-typography: "12px/18px, 600"
    primary-typography: "14px/20px"
    secondary-typography: "12px/18px"
    cell-padding: "8px 16px fine pointer, 12px 16px coarse pointer"
    header-height: "36px fine pointer, 44px coarse pointer"
    two-line-row-height: "content-dependent; preserve action targets"
---

# Design System: PSD Body worn camera Precision Plate

## Overview

**Creative North Star: "Graphite Command Rail + Precision Plates"**

PSD Body worn camera is an operational interface whose premium character comes from exact alignment, controlled density, and immediate status legibility. The graphite rail anchors the application while opaque neutral work surfaces, hairline dividers, and compact page spacing keep attention on live operations rather than decoration.

The workspace extends the Operational Precision foundation across live video, work orders, evidence, maps, people, audit and settings. Its home page offers actual permitted destinations rather than invented metrics. PSD Blue is drawn from the logo's navy wordmark and marks actions, links and focus; the orange mark remains brand identification rather than a warning or action color. Green, yellow, red, blue and gray remain semantic status colors paired with text or icons. The established white branched navigation and selected Prism Glass login are intentional brand exceptions.

**Key Characteristics:**

- Graphite navy application rail with the established white active branch
- Compact, border-led neutral surfaces with little resting elevation
- Continuous summary plates for related metrics; spacing separates controls, data and supporting information
- Dense but readable Noto Sans Thai typography with tabular operational numerals
- Responsive reflow that preserves all information and avoids page-level overflow
- Equal visual intent in light and dark themes rather than mechanical color inversion

For reuse in another project, start with [Reusable UX/UI baseline](#reusable-uxui-baseline) below. It contains transferable rules and an adoption checklist; the PSD tokens, component measurements and dated verification records describe this project only.

## Recorded Refinement — 28 November 2026

The requested pass used `frontend-design` for visual direction and `ui-taste` for the AI-slop review. Its scope was hierarchy, whitespace and consistency with the existing PSD logo across all shipped routes. It refines the established identity and working controls rather than introducing a new product or decorative dashboard.

- **Brand:** Navy actions and links follow the PSD wordmark. Orange remains a small brand accent in the logo; success, warning, danger and connectivity colors retain their semantic meaning.
- **Hierarchy:** One page `h1`, meaningful section headings, clear primary values and subordinate metadata. Shared panel titles render as `h2`. The page heading is 22px on compact screens and 28px from the small breakpoint; full-bleed workspace headings remain 18px.
- **Whitespace:** Standard content uses 16/24/32px horizontal page insets and 24/28/32px vertical insets, with 24px between major regions. Related controls stay together with 12px toolbar gaps. Map and video workspaces keep their full-bleed layout.
- **Surfaces:** Shared data panels and table frames use 12px corners. Related Entra metrics share one divided summary plate. Camera directories use quiet list rows, and empty states avoid a redundant inner dashed border.
- **Actions and motion:** Routine view, edit and link tools use quiet navy icons with 8px corners, a 36px fine-pointer target and a 44px default/coarse-pointer target. Page selection uses a content-only View Transition (180ms entrance, 100ms exit, 4px arrival); the shell stays anchored. A CSS entrance covers browsers without the native API. Content renders immediately and reduced motion removes the route animation.
- **Home:** Show real workspace destinations grouped by Operations, Users & access and System, filtered by the existing permission rules. Do not add placeholder metrics or links to unavailable modules.
- **Preserved identity:** Keep the white active branch in expanded navigation, the neutral selected well when collapsed, the existing PSD logo assets, Noto Sans Thai and the previously selected Prism Glass login. The login's glass treatment and media-stage vignette are intentional exceptions to the restrained operational surfaces.

The detailed contracts below describe the resulting implementation. CSS tokens and shared components remain the runtime source of truth.

### Prism Glass Login

The login follows the approved original Prism Glass reference: use the existing background without an extra blue/teal light layer. Preserve the frosted translucent card with 44% white in light mode, 58% navy in dark mode, a 32px backdrop blur, soft edge highlights and depth shadows. Inputs use the original pale blue borders in light mode and subtle white borders in dark mode. Retain clear field labels, visible keyboard focus and inline validation feedback. Keep the centered footer, existing layout, copy, navigation sizing and authentication behavior.

The latest approved composition and motion are recorded in the [Login and password setup baseline](#approved-login-and-password-setup-baseline--17-december-2026) below.

## Approved Login and password setup baseline — 17 December 2026

This records the user's approved Login and inline password setup cards, including the final single-column setup layout and centered **02 — Soft Tonal** request button. Use this section and its screenshots as the baseline for future auth UI changes unless the user requests a new design. Earlier Slide + Fade, full flip, two-card flip and two-column password proposals are superseded. This auth-specific baseline does not change the operational workspace design above.

### Theme and material

Keep the original [Prism Glass background](src/assets/auth/prism-glass-background.webp), PSD logo assets and Noto Sans Thai Variable. The background covers the viewport, stays centered and has no additional blue/teal glow. Both cards share a responsive scene with a **430px maximum width**, **16px corner radius**, a **1px glass edge**, subtle inner highlights and depth shadows. Keep the language/theme dock at the top right.

| Property | Light theme | Dark theme |
| --- | --- | --- |
| Page canvas | `#dfeafa` | `#111d32` |
| Background image filter | `saturate(0.92)` | `saturate(0.64) brightness(0.26)` |
| Glass card fill | `rgb(255 255 255 / 0.44)` | `rgb(20 33 55 / 0.58)` |
| Glass edge | `rgb(255 255 255 / 0.78)` | `rgb(183 224 255 / 0.22)` |
| Card backdrop filter | `blur(32px) saturate(1.3)` | `blur(32px) saturate(1.18)` |
| Primary action / hover / active | `#16466a` / `#103a5a` / `#0d304d` | `#215b82` / `#1b5075` / `#164566` |
| Muted auth copy | `oklch(0.43 0.03 255)` | `oklch(0.78 0.025 255)` |
| Soft Tonal request fill / text | `#e5eff7` / `#173d59` | `#20394f` / `#d9eafa` |
| Soft Tonal request hover / active | `#d7e7f3` / `#cbdfee` | `#29475f` / `#31536e` |

Card titles use **20px/28px**, semibold, with `-0.01em` letter spacing. Login supporting copy uses **16px/24px**; setup supporting copy uses **14px/20px**. Captions use **12px/18px**. Keep the existing semantic field typography, clear labels, pale blue field edges in light mode, subtle white edges in dark mode and visible keyboard focus.

### Layout contract

- **Login:** retain the centered PSD `ThemeLogo`, `Body Worn Camera` title, supporting text, configured authentication methods, full-width primary action, inline setup switch and centered audit footer. SSO/password availability comes from auth configuration; the reference images show both enabled.
- **Setup header:** use the small **20px `KeyRound` outline icon**, stroke `1.5`, beside the centered `ตั้งรหัสผ่าน` title, followed by the centered supporting sentence. The setup card has no PSD logo. Preserve the airy **32px top padding** and **16px gap below the header**.
- **Setup body:** horizontal padding **24px**, growing to **32px from 640px**; bottom padding **12px**. Keep username, setup code, new password and password confirmation in **four full-width rows at every breakpoint**. Field groups have **12px vertical gaps**. Do not put the two password fields side by side.
- **Password hint:** place `อย่างน้อย 10 ตัวอักษร` on the new-password label row, right aligned, with wrapping when needed. Keep its accessible description connected to the field.
- **Controls:** credential fields remain **46px high**, with **8px corners**. Primary auth buttons remain **48px high**. Each eye toggle retains a **44px target** and the password input reserves **48px right padding (`pr-12`)**, including when callers supply horizontal padding. Long visible or masked passwords must never run beneath the eye icon.
- **Request code section:** fine top divider, **16px top margin**, **12px top padding** and **8px internal gap**. Center its helper copy. The Soft Tonal button is full width, at least **44px high**, with **12px corners**, **12px horizontal / 10px vertical padding**, and **14px medium** text. Center the complete `ShieldKeyhole + label + ArrowRight` group, with **10px gaps** and **16px icons**, stroke `1.5`. Icons are decorative; the label may wrap.
- **Setup footer:** centered `ArrowLeft + กลับไปหน้าเข้าสู่ระบบ`, separated by a fine border. Use **6px vertical footer padding** and retain the **44px minimum back-button target**.
- **Short viewports:** at viewport heights **780px or less**, setup uses **8px page padding vertically** and **0px stage padding vertically**. Preserve the existing responsive Login spacing independently.

At the captured default Thai state, the setup card is **646px high** and fits without document or internal vertical scrolling at **1280×720** and **390×844**. These are reference measurements, not a fixed card height. Allow content to grow for translations, validation, server feedback, zoom and the on-screen keyboard; keep all controls reachable. Do not hide vertical overflow to conceal layout problems or shrink touch targets to match a screenshot.

### Motion contract

The initial page arrival and the switch between cards are separate animations. Preserve both.

| Interaction | Approved motion | Timing |
| --- | --- | --- |
| First Login arrival | Gentle side reveal: opacity `0 → 1`, `translateX(24px) → 0`, `rotateY(-4deg) → 0`, perspective `1600px`. No arrival from below. | **900ms**, `cubic-bezier(0.22, 0.8, 0.32, 1)` |
| Incoming form | Depth + Blur: `y: 6 → 0`, `z: -100 → 0`, `rotateY: ±7deg → 0`, `scale: 0.965 → 1`, `blur: 8px → 0`. Setup direction is `+1`, Login is `-1`. | **120ms delay + 880ms**, easing `[0.22, 0.8, 0.32, 1]`; opacity `0 → 1` over **650ms** with the same delay and `EASE.fade` |
| Outgoing form | `y: 0 → 3`, `z: 0 → -70`, `rotateY: direction × -6deg`, `scale: 1 → 0.97`, `opacity: 1 → 0`, `blur: 0 → 6px`. | **500ms**, `EASE.fade = [0.4, 0, 0.6, 1]` |
| Card height after a switch | Smoothly follow measured incoming content height. Set the initial height immediately so the card does not rise from a zero-height wrapper. | **1000ms** after switching; **0ms** on initial mount |
| Transient cast shadow | Opacity `[0, 0.12, 0]`, scale X `[1, 0.94, 1]`, Y `[0, 5, 0]`, keyframe positions `[0, 0.4, 1]`. | **1000ms**, `EASE.inOut = [0.65, 0, 0.35, 1]` |

The complete switch settles in **1 second**, with a soft deceleration. Keep `AnimatePresence initial={false} mode="sync"` and the scene's `perspective: 1600px`, origin `50% 45%` and `preserve-3d`. The overlap is intentional for this depth transition; retain the fading/blurred exit rather than abruptly replacing the visible card. The initial `.auth-form-scene` reveal runs on mount and does not replay on each form switch. Legacy upward entrance keyframes must not be applied to the active `AuthFormCard`.

Three.js supplies only the subtle directional reflection on the card during the switch. Keep its lazy loading, graceful fallback when WebGL/loading is unavailable, cancellation of late work, animation cleanup and context release. The form must remain usable without the reflection.

Honor `prefers-reduced-motion`: remove the decorative entrance, depth/blur movement, reflection, shadow animation and height delay; switch directly and focus the destination immediately. Normally the departing panel becomes `aria-hidden`, loses focus and stops receiving pointer input; the arriving panel stays `aria-busy` and non-interactive until its animation completes, then receives focus.

### Navigation and behavior to preserve

Both views live on **`/login`**. Switching forms must preserve the current URL, including query and hash; do not restore a separate `/setup-password` page. Retain username continuity and sensitive-field resets, focus on setup username after opening, focus on Login username after going back, and focus on Login password after successful setup. Keep authentication, request-code loading/success/error states, validation, permission rules and Thai/English translations intact.

### Approved screenshot references

Captured **17 December 2026** from the current client source in an isolated local preview with SSO and password login enabled. No credentials were entered and no forms were submitted; `somchai.s` and `XXXX-XXXX` are placeholders. Focus rings shown after a form switch are intentional. These are settled UI references; animation timing is specified above rather than inferred from a still image.

| Reference state | Login | Password setup |
| --- | --- | --- |
| Light, desktop: Login **1280×900**, setup **1280×720** | ![Approved light desktop Login](../docs/design/auth/2026-12-17/login-desktop-light.jpg) | ![Approved light desktop password setup](../docs/design/auth/2026-12-17/setup-desktop-light.jpg) |
| Dark, desktop: Login **1280×900**, setup **1280×720** | ![Approved dark desktop Login](../docs/design/auth/2026-12-17/login-desktop-dark.jpg) | ![Approved dark desktop password setup](../docs/design/auth/2026-12-17/setup-desktop-dark.jpg) |
| Light, mobile viewport: **390×844** | ![Approved light mobile Login](../docs/design/auth/2026-12-17/login-mobile-light.jpg) | ![Approved light mobile password setup](../docs/design/auth/2026-12-17/setup-mobile-light.jpg) |
| Dark, mobile viewport: **390×844** | ![Approved dark mobile Login](../docs/design/auth/2026-12-17/login-mobile-dark.jpg) | ![Approved dark mobile password setup](../docs/design/auth/2026-12-17/setup-mobile-dark.jpg) |

Original JPEG files and [capture metadata / viewport measurements](../docs/design/auth/2026-12-17/references.json) are versioned in `docs/design/auth/2026-12-17/`. Mobile references use desktop-browser viewport emulation; they do not certify a physical device or an open software keyboard.

### Checks for future auth UI changes

1. Compare both cards with the light/dark references at the documented desktop and mobile dimensions. Preserve the setup header spacing, single-column passwords, centered Soft Tonal group and room for the eye toggle.
2. Reload `/login` and confirm the **900ms side fade** without upward travel or initial height growth. Switch in both directions and confirm the **1-second Depth + Blur** settles smoothly; inspect intermediate frames for clipping, scrollbars, abrupt replacement and inaccessible outgoing controls.
3. Confirm the URL is unchanged, focus moves after the transition, username continuity remains correct and reduced motion switches directly. Check keyboard navigation and both translations.
4. Check long passwords in masked/visible states and additional content from validation/request/server feedback. Keep vertical scrolling available when genuinely needed; at the default reference sizes, document width must not exceed viewport width and the normal setup state must fit without vertical overflow.
5. For runtime changes, run the relevant tests, frontend build/lint and the full coverage gate; retain the project's **100% thresholds**. Updating only this documentation or its reference images does not change coverage instrumentation. Refresh dated references when a new design is approved rather than silently treating an older proposal as current.

Implementation references: [page layout](src/features/auth/LoginPageLayout.tsx), [Login state and form](src/features/auth/LoginPage.tsx), [setup form](src/features/auth/SetupPasswordForm.tsx), [card transitions](src/features/auth/AuthFormCard.tsx), [reflection lifecycle](src/features/auth/AuthTransitionReflection.tsx), [Three.js reflection](src/features/auth/renderAuthReflection.ts), [password input](src/components/ui/password-input.tsx) and [auth styles](src/styles/tailwind.css).

## Compact operational layout — 8 December 2026

Operational pages use 36px inputs, selects, buttons, and tabs with a fine pointer.
Coarse pointers retain 44px controls. Use 4px between a label and its field on desktop,
8px between related filters, and 16px between page sections. Standard page titles use
22px at every breakpoint. Full-bleed map and video workspace titles remain 18px.
The Prism Glass login retains its 46px credential fields and existing composition.
The user create/edit dialog uses 40px controls, 6px label gaps, and 16px row gaps
with a fine pointer. Its two-column desktop layout and 44px touch controls remain.

Page insets are 16px vertically and 16/20/24px horizontally at the base, small,
and extra-large breakpoints. Table headers are 36px on desktop. Cells use 8px vertical
padding on desktop and grow to fit content and action targets. Map and live-wall
camera lists use 8px gaps. Evidence controls retain independent scrolling and a visible
action footer.

`node scripts/verify-compact-layout.cjs --compact --interactions` checks all 13 routes at 1440, 1024,
and 390px with isolated API fixtures. Run it from `client` against a local Vite server.
Set `LAYOUT_QA_URL`, `LAYOUT_QA_OUTPUT`, and `LAYOUT_QA_BROWSER` for the server, screenshots,
and optional browser executable. `PLAYWRIGHT_MODULE_PATH` can point to an existing
Playwright installation. Screenshots and `results.json` go outside the repository by default.
`LAYOUT_QA_PAGES` limits a run to comma-separated page names. `LAYOUT_QA_WIDTHS` overrides
the viewport widths. This check covers layout
and browser interactions; it does not validate live camera hardware or production APIs.

## Decision Priority and Source of Truth

When design goals conflict, resolve them in this order:

1. **Task completion:** The operator can complete the job without guessing, losing entered data, or taking an unsafe action.
2. **Clarity and readability:** Labels, values, status, and next actions remain understandable during a quick operational scan.
3. **Accessibility:** Keyboard, focus, contrast, target size, assistive technology, and reduced motion are part of the default experience.
4. **Consistency:** Existing tokens and shared components take precedence over page-specific styling.
5. **Brand and aesthetics:** Premium character comes from precision, restraint, and material quality after the first four needs are met.

`src/styles/tailwind.css` is the runtime source of truth for visual tokens. Shared components in `src/components/ui` and `src/components/command-center` are the implementation source of truth for controls and common states. This document defines intent and usage contracts; it must not duplicate a temporary page implementation or authorize unsupported data and behavior.

**The Familiar Operations Rule.** Prefer interaction patterns that operators already understand. Novel presentation is acceptable only when it makes the task faster or clearer and remains fully labelled.

**The One Primary Decision Rule.** Each page, dialog, panel, or form step has one visually dominant next action. Secondary, tertiary, and destructive actions must not compete with it.

## Colors

The palette is a cool neutral instrument field with graphite structure and a single PSD blue interaction voice. `src/styles/tailwind.css` remains the runtime source of truth for both themes.

### Primary

- **Command PSD Blue:** Use for primary actions, focus, interactive selection and links. Preserve the application rail's existing white active branch and neutral collapsed selection.
- **Readable PSD Blue Link:** Use the contrast-adjusted link role for PSD blue text on neutral surfaces; do not substitute the button fill token for small text.

### Neutral

- **Quiet Canvas:** The application background behind all work surfaces.
- **Opaque Surface:** A cool off-white plate and panel background that avoids pure white glare. Dashboard surfaces do not use translucency.
- **Raised Neutral:** Quiet internal grouping, selected-control wells, and skeleton contrast.
- **Operational Ink:** Primary copy, headings, and changing numeric values.
- **Secondary Ink:** Supporting labels and metadata that remain readable at compact sizes.
- **Hairline:** One-pixel panel borders, row separators, and internal metric dividers.
- **Graphite Rail:** The persistent navigation structure; its darker variant preserves the same hierarchy in dark mode.

### Tertiary

- **Status Success, Warning, Danger, Info, and Unknown:** Reserve these roles for system state. Always pair them with a label, icon, or explicit value.

### Named Rules

**The One PSD Blue Voice Rule.** PSD Blue identifies selection, action, links, and focus; it is not a decorative wash.

**The Status Has Language Rule.** Semantic color never carries meaning by itself; status also appears as text, an icon, or both.

### Contrast and Saturation

- Normal text must reach at least 4.5:1 contrast against its actual background. Large text and meaningful non-text graphics must reach at least 3:1.
- Light mode may use slightly clearer saturation for recognition, but never at the cost of readable text or calm operational scanning.
- Dark mode uses controlled chroma and opaque surfaces. Do not reproduce light-mode colors by simple inversion.
- Pure black and pure white are avoided for large surfaces and primary copy; the neutral ink and surface tokens reduce glare while retaining contrast.
- Destructive red is reserved for destructive actions, irreversible confirmation, and true error states. Warnings and high priority are not automatically destructive.

## Typography

**Display Font:** Noto Sans Thai Variable (with UI sans-serif and system fallbacks)  
**Body Font:** Noto Sans Thai Variable (with UI sans-serif and system fallbacks)

**Character:** One family serves Thai, English, and numerals so mixed-language controls align on a common baseline. Working content stays within the 12–22px range beneath responsive page titles.

### Hierarchy

- **Display** (28px/36px, semibold): Standard page titles from the small breakpoint.
- **Heading** (22px/28px, semibold): Compact page titles, primary operational figures and prominent section emphasis.
- **Title** (18px/24px): Section emphasis and responsive metric values.
- **Body** (16px/24px): Explanatory prose and comfortable reading, normally capped at 70ch.
- **Label** (14px/20px): Application chrome, navigation, controls, and dense panel titles.
- **Caption** (12px/18px): Metadata, compact labels, timestamps, and secondary descriptions.

Metrics, timestamps, identifiers, and other changing numeric data use tabular numerals. Dashboard titles use the standard page hierarchy and do not add an eyebrow merely for decoration.
Shared page descriptions use 14px/20px with a 4px gap below the title and a maximum width of 70ch. Longer explanatory prose retains the 16px/24px body role. Use heading levels to describe the document structure; visual size alone does not establish hierarchy.
Use `nwl-mono` for operational identifiers and technical metadata: it retains Noto Sans Thai
with aligned numerals, as in Internal-BodyCam. Do not substitute the `font-mono` family.
Work-order numbers use the `work-order-id` style at 14px/20px semibold in the readable brand-link color;
job titles use 14px/20px medium and table headers use the muted surface.

Work-order rows expose a quiet rounded-square view tool in a sticky right-hand tools column. The view tool
and work-order number open a detail dialog over the list, preserving filters, pagination and
scroll position. Match Internal-BodyCam's fixed title/number header and internally scrolling
body; keep close and Escape available through loading, empty and error states. Show the job's
actual site coordinates when supplied, without inventing a location or an operating radius.
The selected detail modal uses a compact 40% information pane on the left and a 60% map pane
on the right. Job information, cameras and the timeline share one unboxed information surface,
separated by hairlines. Job fields are aligned label/value rows rather than a spacious form grid.
The map fills the available height below the fixed header, with a site caption and coordinates
below it. The information pane scrolls independently on desktop so the map stays visible.
On narrow screens, both panes stack and the whole body scrolls. Camera details show name/code
and a separate connectivity badge. Keep real coordinates and the existing map controls.

Form labels use 14px/20px at medium weight. Input, select, textarea, and searchable-select values use 14px/20px on fine-pointer devices and 16px/24px on coarse-pointer devices. Placeholder text uses the same size as the value with muted color and normal weight; it provides an example or hint and never replaces the visible label.

Operational tables use a compact, stable hierarchy:

- **Column header:** 12px/18px, medium or semibold, quiet foreground, sentence/title case rather than all caps.
- **Primary cell value:** 14px/20px, regular or medium according to importance.
- **Secondary cell value:** 12px/18px, muted but contrast-compliant.
- **Identifiers, dates, times, durations, and changing counts:** tabular numerals; align comparable numeric columns consistently.
- **Density floor:** Do not shrink meaningful table copy below 12px to fit more columns. Reflow, truncate locally with an accessible full value, or use contained horizontal scrolling instead.

Headings normally use a 1.2–1.3 line-height; labels, body copy, and Thai prose use approximately 1.4–1.6. Keep prose at roughly 40–75 characters per line, targeting about 65 characters for balanced Thai reading. Test Thai, English, mixed numerals, bold text, and long translated content—not placeholders alone.

**The Instrument Readout Rule.** Operational numbers align and scan like readings, while labels stay subordinate and never compete through scale.

**The Compact Without Cramping Rule.** Density comes from alignment and a limited type scale, not from undersized copy or removing the whitespace needed to distinguish groups.

## Layout

The desktop shell uses a fixed graphite navy navigation rail that is 232px wide and always expanded. The solid card-surface application header is at least 56px high. Standard content routes use horizontal page insets of 16px, 20px from the small breakpoint and 24px from the extra-large breakpoint. Vertical insets are 16px at every breakpoint. The usual content width is capped at 1600px; settings and direct work-order detail use 1200px. Major page regions are separated by 16px.

The home route begins with the welcome title and signed-in user's name, followed by permitted workspace destinations. Groups reflow from one to two to three columns, with 32px between groups and a shared divided list inside each group. Routes without a destination are omitted. The home route has no fleet aggregates, GPS chart or invented activity totals.

Tracking, route history and live video own the full area below the application header and receive no standard page padding. Their operational side panels use 16px control insets and 18px headings. Evidence keeps a 16:9 video stage beside its selection inspector on desktop; the video determines row height, search and range controls scroll independently, and primary playback/export actions remain visible in a separate footer. Export feedback can scroll within the bounded footer while its primary action row stays pinned. On narrow screens, video and controls stack with all controls reachable.

Responsive behavior preserves information rather than hiding it. Row contents may truncate locally, but the page must not acquire horizontal overflow at compact, tablet, or desktop widths.

**The First Viewport Rule.** The current task, relevant filters, important data and next action belong in the initial scan. Choose density from the route's actual work rather than filling the screen with decorative summaries.

**The Shared Summary Rule.** Reuse `MetricSummary` for real metrics. Related Entra counts share one continuous bordered surface with internal dividers; do not introduce one equally prominent floating card for every count.

### Grid and Spacing Contract

- Use the shared 4/8/12/16/24/32px spacing family. Page-specific arbitrary gaps require a documented layout reason.
- Keep a label close to its control, normally 8–12px; separate field groups by about 24px; separate the action area from the final field group by about 24–32px.
- Align page titles, filters, cards, tables, form controls, and dialog actions to shared edges. Misalignment is treated as a hierarchy defect, not decoration.
- Use proximity to communicate grouping. Related information stays close; unrelated tasks receive a visible gap, divider, heading, or separate surface.
- Chunk long or complex information into named groups. Do not treat a fixed number of items as a universal limit; group according to the user's mental model and decision.
- On smaller widths, reduce columns and reflow regions instead of scaling all typography and targets down.

## Elevation & Depth

The system is flat by default. Opaque surface contrast, one-pixel borders, and tonal grouping establish depth for dashboard plates and panels; resting dashboard surfaces do not use decorative shadows. The existing low, medium, and high elevation tokens remain available for raised actions or selected segmented tabs, menus, and dialogs/toasts respectively. Keyboard focus uses an explicit PSD blue ring rather than shadow-only feedback.

### Shadow Vocabulary

- **Low elevation** (`var(--shadow-low)`): Raised primary actions and the selected segment inside a muted control well.
- **Medium elevation** (`var(--shadow-medium)`): Menus and transient overlays.
- **High elevation** (`var(--shadow-high)`): Dialogs, drawers, and toast notifications.

**The Border Before Shadow Rule.** A persistent operational surface earns structure from its border and alignment; elevation is reserved for interaction hierarchy.

## Shapes

Precision Plates use a role-based corner scale: 6px for compact segments, 8px for controls and interactive rows, 12px for shared panels/table frames and the continuous summary plate, and 16px for the approved login card. Full circles are reserved for status dots, avatars and established pill controls such as the language switcher.

One-pixel dividers group content inside continuous plates. Use `border-border` explicitly on table rows so dark mode does not inherit a bright default border. Related summary icons may use the corresponding semantic tone; ordinary view, edit and link actions remain in the navy interaction family.

**The Role-Based Radius Rule.** Choose corners from the shared scale according to the surface's role. Rounding does not replace hierarchy or spacing.

Nested surfaces use progressively smaller radii: an inner control or tile must not appear more rounded than the panel containing it unless it is a true pill or circle. Boxed fields are the default; underline-only inputs do not provide enough affordance for this operational context.

## Components

### Buttons and Actions

- **Primary:** Solid PSD navy, one dominant action per context. Use an explicit verb such as Save, Create work order, Assign, Retry, or Export.
- **Secondary:** Neutral filled or outlined treatment for useful alternatives that should remain visible.
- **Tertiary:** Ghost or link treatment for low-emphasis actions such as Cancel, Back, or View details.
- **Destructive:** Red treatment only when the action destroys, removes, cancels, or irreversibly changes data. Confirmations name the object and consequence.
- Avoid generic labels such as Yes, No, OK, Submit, or Continue when a more specific action is available.
- Icon-only actions require an accessible name and a tooltip when the meaning is not universally clear. The icon may be 16–20px while its hit area remains large enough to operate.
- Button horizontal padding is normally about twice the vertical padding, with enough width for Thai and English labels without crowding.

All interactive components provide relevant default, hover, focus, active, selected, disabled, loading, success, and error states. Do not add a visual state that cannot be explained by a real product state.

### Touch Targets and Input Modality

- The default control and touch target is at least 44×44px. This applies to icon buttons, navigation, tabs, row actions, date steppers, clear buttons, and upload/remove controls—not only primary buttons.
- Adjacent compact targets keep a 4–8px separation or an equivalent non-overlapping hit-area boundary.
- On a fine pointer, dense secondary controls inside tables and menus may use a 36–40px target when 44px would materially damage comparison density. They must remain keyboard accessible, visibly focused, and at least 44px on coarse pointers.
- Never infer touch capability from viewport width alone; use input-modality-aware styles where density changes.
- A small visual icon does not authorize a small hit area. Do not make the whole row clickable when the row contains competing nested actions.

### Form Controls and Field Anatomy

- Use a visible label above every input. Placeholder text is optional guidance, never the only label.
- Mark optional fields with localized “optional” text when helpful; do not add repetitive required markers to every field when most fields are required.
- The field sequence is `label → control → hint or error`. Error text occupies the same message position as the hint and is programmatically associated through `aria-describedby`; invalid controls expose `aria-invalid`.
- Errors state what happened and how to recover. Prefer “เลขประจำตัวผู้เสียภาษีต้องมี 13 หลัก” over “ข้อมูลไม่ถูกต้อง”. Show the error next to the affected control and provide a page/form summary only when several errors would otherwise be missed.
- Inputs, selects, and comboboxes use a 36px control rhythm on fine pointers and 44px on coarse pointers, with 12px horizontal padding, 8px radius, visible border, and explicit focus ring. Textareas grow to fit multiline input.
- Disabled fields remain legible but clearly unavailable. Read-only data must not be styled as a disabled field when users still need to copy or inspect it.
- Use native or purpose-built controls that match the data: radio for one choice, checkbox for independent multiple choices, date/time controls for dates, and structured entry only when the structure helps recognition.
- Default to a single vertical form flow. Two columns are allowed only for short, strongly related values on sufficiently wide screens; collapse them without changing reading order.
- Ask only for information required by the current workflow. Progressive disclosure is preferred to a long form with conditional fields shown prematurely.

### Input Masks and Data Entry

- Masks may add spaces, dashes, or grouping while the user types, but stored and submitted values are normalized to the API contract.
- Validation compares normalized values so formatting-only edits do not create false changes.
- Preserve caret behavior, deletion, paste, autofill, and selection. Never silently discard a valid character merely to maintain decoration.
- Set the appropriate `type`, `inputMode`, autocomplete purpose, and localized example for telephone, numeric identifier, date, time, email, and search data.
- Communicate the expected structure before an error occurs. If the mask is strict, provide a short visible example or hint.
- Do not mask free text or values whose format varies legitimately. Formatting must reduce cognitive load, not force users to fight the field.

### Searchable Selects and Choice Controls

- Long option lists support both typing and scrolling. Match normalized labels, preserve the selected value, and provide clear empty and disabled-option states.
- Comboboxes support Arrow Up/Down, Enter, Escape, focus restoration, active option announcement, and a visible clear action when clearing is allowed.
- Avoid presenting an exhaustive wall of choices. Group, filter, or progressively narrow options where the domain supports it.
- Add an “Other” option only when the product genuinely accepts a value outside the controlled vocabulary and can store or route it safely.

### Multi-step Forms

- Split a form into steps when sections represent distinct decisions, dependencies, or validation boundaries—not merely to make the page look shorter.
- Show the current step, total progress, step names, and completed states in text as well as visuals. The progress indicator is navigation only when completed steps are actually editable.
- Validate fields needed for the current transition before advancing. Preserve all entered data when moving back, editing a completed section, or encountering a submission error.
- Keep concise summaries of completed steps visible below or beside the current step when space allows. Each summary names the section, shows the values most useful for recognition, and offers an explicit Edit action.
- The summary is not a second form. It omits empty optional values, protects sensitive data, wraps long content safely, and returns users to the relevant step without clearing later compatible answers.
- The final review names the action and consequence before submission. Back remains secondary; the submit action becomes primary only on the final step.
- The work-order create flow uses a compact segmented step rail: completed steps are directly editable, the immediate next step performs the current validation boundary, and later steps remain disabled. Keep a labelled Next action in the sticky action area as the discoverable forward path; a separate Previous action is unnecessary because completed steps and Summary Edit provide direct backward navigation. Cancel remains available and Create becomes primary only on the final step.
- The active segment and step content move with short, direction-aware spring transitions. Forward content enters from the right and backward content enters from the left; the current form and its Summary move as one unit without height animation. Completed steps pair a check icon with the label, and `prefers-reduced-motion` removes movement without hiding the state change. Every segment remains a native keyboard-operable control with a minimum 44px target.

### Application Shell

- **Rail:** Solid graphite, fixed at 232px on desktop, with 12px horizontal navigation padding. Mobile navigation opens in a drawer.
- **Brand/header rhythm:** The brand block and application header share a 56px minimum height and a separating hairline.
- **Navigation:** All groups stay expanded under non-interactive headings. Rows are 40px tall on desktop and 44px in the mobile drawer, with 14px labels, 16px icons and a 40px branch indent. Group headings use 12px semibold text. Preserve the white active branch and label; inactive items use quiet graphite foregrounds and a darker hover surface. The navigation scrolls on short viewports.
- **Motion:** The active group marker and branch follow route changes and honor reduced-motion preferences.

### Operational Summaries

- **Structure:** Use the shared `MetricSummary` for data-derived counts. Entra's four counts share a continuous plate with quiet internal dividers.
- **Responsive grid:** Entra uses two columns on compact screens and four from the extra-large breakpoint; no metric is hidden.
- **Readout:** A semantic icon tile and subordinate label lead a 22px semibold tabular value.
- **States:** Loading keeps each card's geometry with skeleton values; errors show an em dash rather than fabricated totals.

### Shared Data Panels

- **Surface:** Solid card color, 12px corners, a one-pixel border, and no resting shadow.
- **Header:** At least 44px high, with a bottom divider, 20px horizontal/16px vertical padding, an `h2` title and optional right-aligned action.
- **Content:** 16px standard inset, with continuous internal bands allowed to meet panel edges when the grouping needs it.
- **States:** Loading, empty, error, and retry behavior use the shared asynchronous-state pattern and preserve region labels.
- **Content model:** One card or panel represents one concept. If the entire card has only one destination, the full card may be interactive with a visible focus state; otherwise use explicit actions and avoid competing click targets.

### Segmented Controls

- **Shape:** A muted 8px control well containing 6px segments.
- **Selection:** The active segment moves to the solid surface with low elevation; selection remains keyboard-operable and visibly focused.
- **Connectivity filters:** Use the readable `brand-link` role (`text-link`) for small selected labels on the existing primary tint. The primary button-fill color is not a text-contrast substitute in dark mode. Internal separators explicitly use `border-border` so both themes follow the same divider system.
- **Behavior:** Selection changes the existing route filter, tab or layout that it names. It does not imply a new data source.

### Operational Rows and Ledgers

- **Work orders:** Keep existing status tabs and readable work-order identifiers. Preserve the detail dialog, sticky tools and current filters/pagination.
- **Camera directories:** Quiet rows prioritize camera identity and connectivity. Selection receives the meaningful border/tint; ordinary rows do not need an individual shadow or colored icon tile.
- **Audit and events:** Use separators, explicit result/status text and tabular timestamps. Supporting technical context stays subordinate to the actor and event.

### Data Adaptation

Every surface uses its existing production data and permissions contract. Do not invent device records, aggregate metrics, chart series, API fields or implied drill-down behavior to mimic a reference image. Browser QA fixtures are test content, never product requirements.

### Live camera wall

The live wall reuses Internal-BodyCam's camera rail and screen composition: a 320px camera list
beside a full-height grid, compact screen headers and 1/4/6/9/16 layouts. On narrow screens,
the camera list sits above the controls and video screens keep their 16:9 aspect ratio.
The live wall and tracking map share one connectivity filter: all, online, offline and unknown.
Filtering changes the camera list only; assigned screens stay open. Keep the fleet total separate
from the filtered result count and provide a clear action to reset search and status together.
On desktop, nine screens keep at least the tile height of the six-screen layout. The video
area scrolls vertically to reveal the third row while layout controls stay above it.

Video stages stay dark in both themes to preserve image contrast. The reference's restrained
neutral vignette is intentional here: stage `oklch(0.19 0.025 258)` to `oklch(0.075 0.015 258)`,
foreground `oklch(0.8 0.015 255)`, icon `oklch(0.52 0.02 258)`, title `oklch(0.86 0.012 255)`
and hint `oklch(0.7 0.02 258)`. Stage actions use `oklch(0.22 0.02 258)`, hover
`oklch(0.28 0.02 258)` and border `oklch(0.42 0.02 258)`. These fixed media colors do not
replace semantic colors on the camera list, controls or screen headers.

### Operational Data Tables

- Use a 44px header and 12px vertical/16px horizontal cell padding. Typical two-line rows are approximately 64–72px high; wrapping content may increase height. Preserve targets and readability when choosing density.
- Put the most identifying value first and its supporting context directly beneath it. Metadata is muted rather than made smaller than the 12px caption floor.
- Status uses a semantic dot or icon plus a text label. Priority, assignment, and timestamps remain independently understandable without color.
- Align columns consistently across rows. Numeric values align for comparison; prose aligns to the reading edge. Keep action columns narrow and predictable.
- For reference-heavy work-order rows, align cells to the top and reserve readable widths for references, time windows, teams and cameras. Keep each short reference on one line; allow contained table scrolling when the columns no longer fit. Show camera identity above its connectivity badge so the two do not compete for horizontal space.
- Row actions stay visible and operable. Use a labelled primary row destination when appropriate and an overflow menu for secondary actions; destructive actions do not sit beside routine actions without separation.
- At phone widths, a short vertical stack of row tools can preserve the reading area without reducing targets or removing actions. Sticky tools use opaque resting and hover surfaces so scrolling values cannot show through them.
- On narrow screens, first remove nonessential repetition, then allow contained horizontal scrolling inside the table frame or use a deliberate stacked representation. Never cause page-level horizontal overflow or shrink the text below the type contract.
- A horizontally scrollable data region exposes a subtle edge fade toward hidden content, receives an accessible label, and joins the keyboard tab order only while content actually overflows. Recalculate this state when its columns or container size change; after scrolling, update the edge cues to match the remaining content in each direction.
- Headers use correct table semantics and scope. Sorting, selection, pagination, and row menus are keyboard operable and communicate their state.

### Loading, Empty, Error, and Success States

- Skeletons mirror the approximate geometry and count of the final content. Use generic spinners only for a compact action whose surrounding layout already exists.
- Loading labels remain available to assistive technology; shimmer and spinners stop under reduced-motion preferences.
- Empty states distinguish “no data exists” from “no results match the current filters.” Give the next useful action when one exists.
- An empty state inside an already bordered table frame or panel does not add a second dashed frame.
- Error states explain the affected scope and recovery path. Retry preserves filters and entered information whenever safe.
- Success feedback confirms the completed object or action and does not block the next operational task unnecessarily.

## Iconography and Imagery

Lucide is the shared interface icon system. Use its outline language consistently—normally 16px in compact controls, 18px in rows, and 20px in prominent actions—with approximately 1.5–2px stroke weight. Do not mix icon packs, filled glyphs, emoji, or custom metaphors inside standard navigation and actions unless a product-specific symbol has been reviewed as part of the system.

Icons reinforce a nearby label or familiar action; they do not fill empty space. Ambiguous icons need a visible label or tooltip. Decorative icons are hidden from assistive technology, while meaningful stand-alone icons receive an accessible name.

Operational imagery—maps, camera previews, thumbnails, evidence, avatars, and attachments—must be sharp at its rendered size, preserve the important subject when cropped, and use a stable aspect ratio within each component type. Provide responsive dimensions and compression appropriate to the actual display. Meaningful images require useful alt text; decorative imagery uses empty alt text. A blurred, incorrectly cropped, or misleading evidence image is a functional defect, not a polish issue.

## UX Writing and Content Density

- Labels name the information; buttons name the action; headings name the decision or group. Avoid internal implementation terms when operators use a clearer domain term.
- Use concise sentence or title case appropriate to the language. Avoid all caps, decorative eyebrow text, and punctuation used only for visual emphasis.
- Error copy includes the problem and recovery. Empty-state copy explains why the region is empty and what the user can do next. Confirmation copy names the affected object and irreversible result.
- Prefer direct Thai and English translations that preserve intent over equal character length. Layouts must tolerate longer translations without clipping controls.
- For long optional descriptions, show a bounded preview with a labelled expand/collapse action rather than uncontrolled overflow or an unexplained ellipsis.
- Do not repeat the same status, owner, or timestamp in adjacent regions unless the repetition supports a distinct decision.

## Accessibility and Responsive Contract

Apply the local UX rules in `C:\Skills\UX-UI\ux-design-rules\SKILL.md` and the examples in
`C:\Skills\UX-UI\assets` alongside the Internal-BodyCam reference. Prefer shared components
for equivalent controls and data panels. Connectivity badges stay on one line in dense tables;
setting descriptions lead their technical keys, and visible labels focus their controls.

- Every control has an accessible name, visible keyboard focus, logical focus order, and keyboard behavior matching its role.
- Selection, severity, validation, and availability never rely on color alone. Pair color with text, icon, shape, or state attributes.
- Focus rings remain visible in light and dark themes and are not clipped by `overflow: hidden` containers.
- Motion communicates a change of state, generally within 150–200ms. Honor reduced motion by removing nonessential animation while preserving the state change.
- Frequent page navigation renders content immediately with a short content-only transition. Preserve route remount behavior, full-bleed map/video layout, keyboard focus and interrupted navigation; reduced motion shows the destination immediately.
- Test at 320, 375, 768, 1024, 1280, and 1440px reference widths, plus 200% zoom. Test both pointer modes where control density differs.
- Test real Thai and English content, long names, large numbers, empty values, validation messages, loading, permissions, and network failure.
- Local truncation must expose the full meaningful value through a title, tooltip, expansion, or detail view. Primary actions and recovery actions must never be clipped or unreachable.
- Responsive adaptation preserves task order and information hierarchy. Reordering visual regions must not create a conflicting DOM or keyboard order.

## AI-Slop Review Rules

- Derive the palette from the PSD logo and reuse semantic tokens. Do not assign a different accent to each page or use warning/success colors to decorate routine actions.
- Establish hierarchy with type, alignment and proximity before adding another card, border, badge or background.
- Keep related summary metrics on a shared plate when they belong to one comparison. Avoid repeating an identical icon/title/value card as the entire page structure.
- Use quiet rounded-square row tools. Circles remain appropriate for the existing avatar, status dots and pill controls.
- Do not add decorative eyebrows, all-caps labels, arbitrary section numbering, emoji icons, gradient headings, glow effects or ornamental charts.
- Do not add invented KPIs, sample customer claims or unsupported product capabilities. Empty, filtered-empty, loading, error and recovery states remain real product states.
- Keep routine route changes responsive. The shared content transition preserves orientation without delaying rendering and honors reduced motion.
- Preserve deliberate exceptions: the approved Prism Glass login, white branched navigation and dark video stages. Anti-slop rules do not authorize replacing those established choices.
- Review actual rendered screens in both themes and Thai/English, including long values and compact widths. A clean build or a subjective “less slop” score is not visual evidence.

## Design Review Checklist

Before a UI foundation or feature is considered ready, verify:

- [ ] The primary task and one primary action are immediately identifiable.
- [ ] Type uses the 12/14/16/18/22/28px scale and the operational table/form contracts where applicable.
- [ ] Spacing uses the shared scale; labels, groups, sections, and actions have visibly different relationships.
- [ ] Controls have relevant default, hover, focus, active, selected, disabled, loading, success, and error states.
- [ ] Coarse-pointer targets reach 44×44px; dense fine-pointer exceptions remain keyboard accessible and restore 44px for coarse input.
- [ ] Labels remain visible, placeholders are hints only, masks preserve editing, and errors state how to recover.
- [ ] Long forms preserve data, show progress, and expose completed-step summaries with Edit actions.
- [ ] Tables preserve 12/14px readability, semantic headers, accessible actions, and contained responsive behavior.
- [ ] Loading skeletons resemble final content; empty, filtered-empty, error, retry, and success states are intentional.
- [ ] Color meaning is reinforced by text/icon and meets contrast requirements in both themes.
- [ ] Lucide icons are consistent, targets are large enough, and ambiguous icon-only actions have labels or tooltips.
- [ ] Images are sharp, correctly cropped, efficiently loaded, and use appropriate alt text.
- [ ] Thai, English, mixed numerals, long content, permissions, failure states, reduced motion, keyboard use, and 200% zoom have been checked.
- [ ] No page-level overflow or unreachable action appears across compact, tablet, and desktop widths.
- [ ] Palette, corners, row tools and motion follow the AI-slop review rules; intentional brand exceptions remain intact.

## Verification Record — 28 November 2026

This is the recorded outcome of the refinement, not a claim that every future revision has passed the same checks.

- **Coverage:** 13 routes: login, home, live wall, evidence, tracking, route history, users, Entra users, work orders, direct work-order detail, audit logs, settings and not-found.
- **Browser matrix:** Chrome via Playwright at 1440×960 and 390×844 in light/dark Thai, 1024×768 in light English, and 320×740 in light Thai: 78 route/configuration captures. No horizontal document overflow or uncaught page errors was observed. Map captures were repeated after tiles loaded and their opacity settled.
- **Interactions:** Nine paths passed: work-order detail open/dismiss, user filter/empty-state recovery, add-user dialog/dismissal, roles matrix, setting validation/correction, recording selection, live-wall layout selection, map camera selection and mobile navigation.
- **Project checks:** 108 client test files / 945 tests passed; TypeScript/Vite production build, ESLint and `git diff --check` passed. Vite retained the existing large-chunk advisory.
- **Evidence:** `visual-evidence.json` and before/final screenshots were stored outside the repository in the task's temporary `psd-brand-polish-20261128` directory. The `ui-taste` integrity helper passed 87 declared checks and 325 source/artifact hash checks. This validates evidence integrity and coverage, not a subjective design score or pixel-perfect fidelity.
- **Limits:** API/auth content was synthetic data confined to the browser context. Production backend behavior, Microsoft SSO, real camera streaming/export, physical touch devices and the full accessibility/zoom matrix were not verified by this pass. Motion's expected development notice appeared under reduced-motion emulation; no console errors were observed.

## Do's and Don'ts

### Reusable UX/UI baseline

This baseline is intended for operational applications, dashboards and administration tools. Copy this subsection into another project's `DESIGN.md`, then apply its adoption checklist. Marketing and editorial surfaces may use a different visual expression while retaining the accessibility and interaction rules. These rules define review requirements, not a claim that a project has already passed them.

#### Rules to carry forward

1. **Keep one design source of truth.** Reuse semantic tokens and shared components for equivalent controls. Preserve an established identity during refinement; document intentional exceptions instead of introducing page-specific colors, radii or interaction patterns.
2. **Make the task and structure clear.** Give each page a meaningful primary heading, sequential section headings and a localized browser title that identifies its task. Set dialog heading levels for their actual context. Use type, alignment and proximity before adding another card or decorative element.
3. **Separate interactive boundaries from decorative dividers.** Inputs must remain identifiable before focus. Required control boundaries and meaningful state indicators reach at least 3:1 against adjacent colors in each theme; normal text reaches 4.5:1 and large text 3:1. Check actual surfaces and states rather than token names alone. Status and validation also use text, icons or state attributes.
4. **Treat keyboard and focus as part of the flow.** Use native control behavior, accessible names, visible focus and a logical tab order. Dialogs manage focus on entry and restore it on dismissal to the connected opener, or a logical next control if the opener no longer exists. Scrolling and sticky layers must not conceal the focused element.
5. **Keep primary and recovery actions reachable.** In constrained inspectors, let long fields/content scroll separately from the action area when that improves task completion. Bound long progress/error feedback so it cannot displace all actions. On phones, stack regions in a meaningful DOM order and preserve access to every field and action.
6. **Adapt tables without losing the reading area.** Keep row actions predictable and available; pin identifiers only when enough space remains to read scrolling columns. Use contained horizontal scrolling or an intentional stacked layout instead of page-level overflow or smaller text. Label overflow regions and make them keyboard scrollable when needed. Use opaque sticky backgrounds; pin matrix headings only with a tested bounded scroll region.
7. **Lead with human language.** Show task descriptions before technical permission codes or settings keys. Give every field a persistent label and every icon-only action an accessible name. Error messages explain recovery. Layouts accommodate the supported languages, long names, mixed numerals and missing values without hiding essential meaning.
8. **Theme each layer deliberately.** Theme application surfaces independently from maps, imagery and video. If a base map needs a dark treatment, scope it to that layer and verify labels; do not invert markers, semantic colors, popups or evidence. Preserve a media aspect ratio appropriate to the content and test it after layout changes.
9. **Adapt dense components to their available space.** Use component width, not only viewport width, to choose compact states. Remove repeated helper text before removing identity, status or actions. Keep full guidance accessible in a larger/detail context, and avoid clipping the remaining text or collapsing intrinsic component height.
10. **Optimize assets for their rendered use.** Serve appropriately sized/compressed assets, reserve dimensions to avoid layout shifts, preserve aspect ratio and provide meaningful alt text where needed. Compare actual bytes and rendered sharpness; retain original brand/source assets. Optimize existing assets before introducing another dependency or service.
11. **Design the complete state model.** Cover loading, empty, filtered-empty, selected, disabled, permission-denied, validation, failure/retry, progress and success where relevant. Preserve entered data and filters during recovery. Use real API and permission contracts; screenshots and test fixtures do not authorize invented product data or capabilities.
12. **Separate visual size from target size.** An icon may be small while its touch target remains at least 44×44px as the baseline ergonomic rule. Dense fine-pointer exceptions need visible focus and a coarse-pointer alternative. Support reduced motion without hiding state changes; routine navigation should not wait for decorative animation.
13. **Verify the rendered experience.** Inspect representative routes and interactions at compact, tablet and desktop widths, both themes and supported languages. Include the narrowest supported width, long content, zoom, keyboard navigation and overflow checks. Screenshots need a recorded route, state, viewport and fresh runtime; a successful build alone does not prove usability.
14. **Make completion claims match the evidence.** Use meaningful regression checks for changed behavior, then run the relevant type/build/lint checks. Record pass/fail results, remaining advisories and untested scopes. Distinguish fixtures from real services and source review from browser verification; do not claim full accessibility conformance or media-service success from a partial check.

#### Adoption checklist

- Define the receiving product's users, primary tasks, supported languages, themes and devices before applying the baseline.
- Map the semantic roles to its own palette, typography, spacing, components and runtime tokens. Set breakpoints from actual content pressure. PSD colors, font family, navigation dimensions, the 210px tile threshold and asset names are local decisions, not universal defaults.
- Remove references to this repository, local filesystem paths and dated PSD results. Keep only patterns that fit the receiving product, and record its intentional exceptions.
- Add a fresh verification record with the actual routes, states, widths, commands, results and limits. Historical screenshots, test counts and scores are not transferable evidence.

### Do:

- **Do** keep the graphite navy 232px rail, 56px minimum header rhythm and standard 16/24/32px horizontal page insets aligned across the shell.
- **Do** use the shared summary language for actual metrics and continuous plates for related counts.
- **Do** preserve content-driven responsive reflow and all loading, empty, error, retry, keyboard and permission behavior.
- **Do** pair semantic status color with text or an icon and use tabular numerals for changing operational data.
- **Do** adapt reference imagery to the product's real API, permissions, routes, and realtime boundaries.
- **Do** keep visible labels, specific recovery text, appropriate input masks, and summaries of completed steps in long workflows.
- **Do** use one Lucide icon language and keep visual icon size separate from the 44px touch target.
- **Do** keep operational tables at 12px headers/metadata and 14px primary values with predictable row rhythm.
- **Do** verify semantic-theme contrast, relevant layout and component tests, the production build, both themes, Thai/English content, and compact-to-desktop overflow after foundation changes.

### Don't:

- **Don't** invent page-specific KPI styling when the shared summary-card component already expresses the metric hierarchy.
- **Don't** add gradients, glass, glow, hard decorative shadows, oversized hero type, decorative eyebrows or arbitrary panel radii to operational pages. Preserve the documented login and media-stage exceptions.
- **Don't** spend PSD blue on decoration or use success, warning, danger, info, or unknown colors outside semantic status.
- **Don't** use placeholder text as a label, generic errors, unexplained icon-only actions, or Yes/No buttons when the action can be named.
- **Don't** shrink table text or touch targets indiscriminately to create density; use grouping, reflow, and input-modality-aware exceptions.
- **Don't** split a short form into artificial steps or hide completed-step context when users need it to verify later answers.
- **Don't** canonize mock values, temporary sample content, or a device-level register unsupported by the production data contract.
- **Don't** hide dashboard information to make a narrow layout fit or introduce page-level horizontal scrolling.


## Audit corrections — 28 November 2026

- Interactive control boundaries use `--control-border` through `--input`, separately from decorative `--hairline` dividers. Light and dark boundaries must contrast at least 3:1 with canvas and card surfaces. Do not darken every panel divider to achieve input contrast.
- User dialogs restore focus to their connected opener after cancellation, Escape and successful submission. Page headings also set localized browser tab titles; standalone work-order sections use h2 and dialog sections use h3.
- Users and Entra tables pin row actions at every width and account identifiers from the small breakpoint upward. On narrow phones the identity scrolls with the secondary fields, leaving enough space to read each column. Entra row actions use labelled icon buttons on compact screens. Horizontal scrolling remains keyboard accessible. Compact breadcrumbs show the current location; Home remains in the main navigation.
- Permission rows show translated task names before their technical codes. The matrix scrolls in a bounded viewport with pinned column headings and a pinned permission column; each checkbox has the task name as its accessible description.
- The sidebar uses a purpose-sized lossless WebP derived from the existing PSD logo. Preserve the original source asset for other uses.
- Night map styling is scoped to `.map-base-tiles`; camera markers, status colors, popups and video are never inverted. This uses the configured tile source and does not introduce another tile service.
- Dense live-video tiles below 210px show a compact icon/title state. The camera directory retains full instructions, and larger/mobile tiles retain the full helper text.
