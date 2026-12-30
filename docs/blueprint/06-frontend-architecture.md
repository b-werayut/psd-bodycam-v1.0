# Part 6 — Frontend Architecture

> หลักการ: **รักษา design system และ interaction pattern ของ reference** (`client/DESIGN.md`, `client/src/styles/tailwind.css`) · port shell + primitives · เขียนใหม่เฉพาะหน้าที่ domain เปลี่ยน

---

## 6.1 Stack

| ส่วน | ใช้ | หมายเหตุ |
|---|---|---|
| Core | React 18.3 · Vite 6 · TypeScript 5.5 strict | ตาม reference |
| Styling | Tailwind 3.4 + `tailwindcss-animate` + shadcn (Radix) + lucide | copy `tailwind.config.cjs` + `src/styles/tailwind.css` (OKLCH tokens) |
| Routing | react-router-dom 7 (`createBrowserRouter` + route `lazy`) | เพิ่ม `errorElement` + 404 (reference ไม่มี) |
| Server state | TanStack Query 5 | |
| Client state | Zustand เฉพาะ auth (`stores/authStore.ts`) · Context สำหรับ Realtime/Theme/Language | ตาม reference |
| HTTP | axios + single-flight refresh (`lib/apiClient.ts`) | port ตรง |
| Realtime | socket.io-client 4 (`lib/socket.ts`, `providers/RealtimeProvider.tsx`) | port + event ใหม่ |
| Map | Leaflet 1.9 + react-leaflet 4 | เพิ่ม `leaflet.markercluster` (กล้องประมาณ 100 ตัว — DL56) · tile ตั้งด้วย env `VITE_MAP_TILE_URL` / `VITE_MAP_TILE_ATTRIBUTION` (`components/map/mapConfig.ts`) · ไม่ตั้ง ⇒ tile สาธารณะของ OpenStreetMap · production ใช้แบบนี้ไปก่อน (DL102: ผู้ใช้ประมาณ 500 คน) · ถ้า OSM บล็อกหรือผู้ใช้เพิ่มมาก ตั้ง tile server ตาม `docs/runbooks/tile-server-request.md` แล้วตั้ง `VITE_MAP_TILE_URL=/tile/{z}/{x}/{y}.png` · ค่าของ production อยู่ใน `client/.env.production` ที่ commit (pipeline ไม่ส่ง build arg — ตัวอย่าง `client/.env.production.example`) |
| Video | hls.js (dynamic import) | port `StreamPlayer` |
| Talk | AudioWorklet + raw WebSocket | port `features/talk` |
| Auth SSO | `@azure/msal-browser` (lazy) | port `msalClient.ts` |
| Charts | echarts 6 (ยังไม่ใช้ — แดชบอร์ดใช้แท่ง SVG/CSS, DL90) | port `EChart.tsx` เมื่อมีหน้าที่ต้องใช้ |
| i18n | custom (`src/i18n`, th/en) · default `th` | แยกไฟล์ locale ต่อ feature (reference เป็นไฟล์เดียว ~2.1k บรรทัด) |
| Quality | Vitest + Testing Library · **เพิ่ม ESLint + `tsc --noEmit` ใน build/CI** | reference build ไม่ typecheck |

---

## 6.2 Feature-based Folder Structure

```
client/src/
  main.tsx
  app/
    router.tsx              # createBrowserRouter + lazy routes
    routeAccess.ts          # path → permission (port lib/routeAccess.ts)
    nav.ts                  # เมนู 12 รายการ 4 กลุ่ม (port lib/nav.ts · DL53 · DL111)
    providers.tsx           # QueryClient, Theme, Language, Realtime, Motion
    RequireAuth.tsx  RequirePermission.tsx  NotFoundPage.tsx  RouteErrorPage.tsx
                            # router.tsx: WebRolesOnly ⇒ TEAM_LEADER เห็น features/auth/MobileOnlyPage.tsx ทุก route (DL47, DL105)
  components/
    ui/                     # shadcn primitives (port ทั้งหมด)
    command-center/         # AsyncState, DataPagination, DataTableFrame, DataToolbar, PageHeader,
                            # RowActionsMenu, StatusBadge, ToolButton, MetricSummary, EntitySummary (port)
    layout/                 # AppLayout, AppHeader, AppSidebar, BranchedNav, Breadcrumb, ThemeToggle, LanguageSwitcher
    map/                    # MapCanvas, MarkerClusterLayer, mapConfig (tile จาก env)
    status/                 # DeviceStateBadge + deviceStateTone (P1), WorkOrderStatusBadge, SessionStateBadge (ใหม่ — รวมการ map สถานะ → tone ไว้ที่เดียว)
    charts/                 # EChart (port)
    booking/                # BookingJobCard, BookingStaleBanner (ใหม่ — ใช้ข้ามหลาย feature)
    evidence/               # EvidencePlaybackDialog, RecordingSegmentsPanel, useEvidenceDownload, evidenceExports.api.ts
                            # (port จาก features/evidence ของ reference — player, panel ไฟล์ และ export ใช้ร่วมกันระหว่าง dialog ของใบงาน (work-orders/) และหน้า evidence/ — DL59)
  features/
    auth/                   # LoginPage, msalClient, HomeRoute, sessionRevoked
    dashboard/
    tracking/               # LiveMapPage, useLivePositions, liveMerge, positionAge, CameraDirectoryPanel, CameraPopup (port + refactor)
    tracking-history/       # HistoryPage, historyRange, historyTimeline, RouteLayers (port, ตัด roadMatch) + Export Excel: GpsExportDialog, GpsExportList, gpsExports.api, gpsExportRange (DL106)
    live-wall/              # LiveWallPage — ภาพสดหลายจอ (port)
    streaming/              # StreamPlayer, LiveStreamDialog, streamStops (port — LiveStreamDialog ใช้กับปุ่ม ดูสด ทุกจุด: หน้า ใบงาน, รายละเอียดใบงาน, การ์ดกล้องบนแผนที่ติดตาม · มีปุ่ม talk ในตัวเมื่อผู้ใช้มี `streaming:talk` · ปิด dialog = วางสาย + หยุดสตรีม · วิดีโอ mute ขณะคุย · ปุ่มดูสดแสดงเฉพาะกล้องออนไลน์และผู้ใช้มี `streaming:view-live`: การ์ดกล้องบนแผนที่ติดตาม, คอลัมน์กล้องในตารางใบงาน (ปุ่มไอคอน), รายการกล้องในรายละเอียดใบงาน · กล้องที่มีคนพูดอยู่รู้หลังกดเริ่มคุยเท่านั้น: แสดงข้อความของเซิร์ฟเวอร์ข้างปุ่มและกดซ้ำได้ — DL62, DL86)
    talk/                   # AudioWorklet capture / playback (PCM16LE 8 kHz), `useTalkSession`, `TalkControl` (voice pill), i18n `talk.*` · Vite dev proxy `/api/talk/ws` (ws)
    work-orders/            # WorkOrdersPage (ตาราง + แท็บสถานะ + คอลัมน์กล้อง — DL53), WorkOrderDetailPage, workOrders.api.ts, workOrderActions.ts
                            # (อ่านอย่างเดียว — ใบงานและสถานะมาจาก Booking · DL33)
    evidence/               # EvidencePage — วิดีโอย้อนหลัง รายกล้อง (เลือกกล้อง + วัน → ไฟล์ทุกช่วง + ป้ายใบงาน — DL59), evidenceCameras.ts (กล้องของใบงาน: sessions + DeviceRefs), evidenceRange.ts (ช่วง ≤ 24 ชม. · ตัดให้อยู่ใน workWindow เมื่อเปิดจากใบงาน)
    users/                  # UsersPage (port, ตัด company / แผนก) + EntraUsersPage, entraSync.ts, entraBulk.ts (port — ผู้ใช้จาก Entra · DL53)
    alerts/                 # AlertsPage (`/notifications`), AlertListItem, AlertRealtimeBridge (toast + invalidate), alertQueries (`useAlertCounts`), alerts.api.ts — DL101
    audit/  settings/
                            # ไม่มี sessions/, recordings/, devices/, teams/, integration/, departments/ (DL53)
  lib/                      # apiClient, apiError, authEndpoints, socket, realtimeUrl, queryClient,
                            # paged.ts (Paged<T>), usePermission.ts (ใหม่), time.ts, utils
  i18n/
    locales/th/*.ts  locales/en/*.ts     # แยกตาม feature
  styles/  tailwind.css  global.css
  test/    setup.ts  fixtures/
```

กติกาในแต่ละ feature (ตาม reference): `Page.tsx` · `x.api.ts` (query/mutation + query keys) · pure logic `*.ts` + unit test · `components/` · ไม่ import ข้าม feature ยกเว้นผ่าน `components/` หรือ `lib/`

`client/` คือ web เท่านั้น — แอปมือถือของหัวหน้าทีมเป็น codebase แยก ทีมเราพัฒนาเอง (§6.10 · DL49)

---

## 6.3 Routing

| Path | หน้าจอ | Permission (`anyOf` / `allOf`) | Layout |
|---|---|---|---|
| `/login` | Login (password + Entra) · เข้าสู่ระบบสำเร็จแล้วไป `/` ทุกครั้ง | Public | auth |
| `/` | แดชบอร์ด | `dashboard:view` (ไม่มี ⇒ redirect ไปเมนูแรกที่เห็น) | shell |
| `/live-wall` | ภาพสดหลายจอ 1/4/6/9/16 + talk (แผง talk ของช่องที่เลือก · สายค้างอยู่ที่ช่องเดิมเมื่อย้ายการเลือก · ปิด/แทนที่ช่องนั้น = วางสาย · ทุกช่อง mute ขณะคุย) — ทางเดียวที่ดูวิดีโอของกล้องที่ไม่มีใบงาน (ภาพสดเมื่อออนไลน์ — DL53) | `streaming:live-wall` + `streaming:view-live` | shell full-bleed |
| `/work-orders` | ใบงาน — ตารางใบงานจาก Booking (แท็บสถานะ · คอลัมน์กล้อง + ปุ่ม ดูสด เมื่อกล้องออนไลน์ · ปุ่ม ดูย้อนหลัง เปิด dialog เดียวกับหน้า วิดีโอย้อนหลัง — DL53) | `work-orders:read` (ดูสด ต้องมี `streaming:view-live` · ดูย้อนหลัง ต้องมี `playback:view` · `VIEWER` ดูตารางอย่างเดียว) | shell |
| `/work-orders/by-booking/:externalJobId` | deep link จาก Booking app → redirect `/work-orders/:id` (Part 7 §7.9 — ผู้ใช้ web เท่านั้น) | `work-orders:read` | shell |
| `/work-orders/:id` | รายละเอียดใบงาน (เปิดจากแถวในหน้า ใบงาน / วิดีโอย้อนหลัง · เมนูที่ active = ใบงาน) | `work-orders:read` | shell |
| `/evidence` | **วิดีโอย้อนหลัง** · เลือกกล้องและช่วงวันที่ (วันเดียวหรือหลายวัน ภายในวันนี้ถึง29วันก่อนหน้า เวลา Bangkok) แล้วโหลด segment หลังยืนยันช่วงวันที่ · ไม่มีช่องเวลาในตัวกรองวัน · รายการและ timeline แสดงทุก segment ในช่วงวันที่เสมอ · ค้นหา/เลือกใบงานด้านบนจากชื่อหรือเลขเพื่อเตรียมดูเฉพาะช่วงปฏิบัติงานจริงที่ทับวันที่และขอบวิดีโอที่มี แล้วกด ดูย้อนหลัง · รายการวิดีโอทั้งหมดเป็นการ์ดกระชับ 2 คอลัมน์เมื่อมีพื้นที่พอ และคอลัมน์เดียวบนจอแคบ · แต่ละการ์ดมีปุ่มรหัสใบงานกับเวลาที่ทับ `workWindow` กดเพื่อเลือกช่วงใบงาน แล้วกด ดูย้อนหลัง · กด segment ในรายการหรือ timeline เพื่อเลือกเต็มช่วงและล้างใบงาน แล้วกด ดูย้อนหลัง จึงเล่น; เลือกใหม่ไม่เปลี่ยนวิดีโอที่เปิดอยู่ · ปุ่ม ปิดวิดีโอ ใต้ภาพ หยุด session และคงช่วงที่เลือกไว้เพื่อเปิดใหม่ · รักษาเพดานเล่น 36 ชม.; ช่วงใบงานยาวกว่าเพดานให้เลือกไฟล์ทีละช่วง · เปลี่ยนกล้อง/วันล้าง player และสถานะดาวน์โหลด · URL `?deviceId&fromDate&toDate` แบบวันปลายทางรวมด้วย รองรับลิงก์วันเดียว/ISOเดิม · MP4 เปิด dialog ให้เลือกช่วงย่อยภายในช่วงที่เลือกและยืนยันตาม policy (DL88) | `playback:view` + `devices:read` (export/download ต้องมี `evidence:export`/`evidence:download`; ป้ายใบงานต้องมี `work-orders:read`) | shell |
| `/tracking` | แผนที่ติดตาม | `tracking:view` | shell full-bleed |
| `/tracking/history` | ประวัติเส้นทาง (`?deviceId&from&to`) · เลือกกล้องแล้วค้นหาใบงานจากชื่อ/เลขได้ทันที เพื่อเติมช่วงเวลาปฏิบัติงานจริงก่อนกด ดูเส้นทาง · ช่องวันเวลาเริ่มต้นและสิ้นสุดแสดงข้างกันในแถวเดียว แก้ไขได้โดยตรงตลอด · ช่วงที่กรอกครบใช้กรอง/ตัดช่วงใบงานที่ทับกัน · สลับใบงานยังใช้ขอบค้นหาเดิม; ล้างใบงานคืนช่วงก่อนเลือก · ใบงานเปิดใช้เวลาปัจจุบันเป็นปลายทาง และคงเพดานค้นหา36ชม. · เลือก/พิมพ์ใบงานไม่เรียกเส้นทางจนกดปุ่ม · สรุประยะทางและจุดแวะอยู่บรรทัดเดียว เหตุการณ์เลื่อนพร้อมแผงด้วยแถบเลื่อนเดียว; แสดงช่วงเดิมของแผนที่เมื่อแก้ช่วงใหม่แล้วยังไม่กดดู · ปุ่ม ล้างข้อมูล คืนกล้อง/ใบงาน/ช่วงเวลาและเส้นทางที่แสดงเป็นค่าว่าง พร้อมล้าง `deviceId/from/to` ใน URL และคง `view=history`; คำตอบของคำขอเดิมที่มาทีหลังไม่คืนเส้นทางที่ล้างแล้ว | `tracking:history` (เลือกใบงานต้องมี `work-orders:read`) · ปุ่ม Export Excel ต้องมี `tracking:export` (DL106) | shell full-bleed |
| `/users` | ผู้ใช้ระบบ (+ matrix สิทธิ์) | `users:read` | shell |
| `/entra-users` | ผู้ใช้จาก Entra (port หน้าเดียวกันของ reference — DL53) | `users:manage` | shell |
| `/devices` | **กล้องในระบบ (DL111)** — รายการกล้องที่ระบบรู้จักจาก DSS + สถานะสด · ปุ่ม Sync รายการกล้อง (`org:manage`) · ผู้มี `org:manage` sync อัตโนมัติ 1 ครั้งเมื่อเปิดหน้า (toast เฉพาะเมื่อมีกล้องเพิ่ม / หาย / กลับมา หรือรายการไม่ครบ · 409 เงียบ) และเห็นคอลัมน์ "ใน DSS" (พบ / ไม่พบ + ตั้งแต่) ต่อจาก สถานะ · กล้องที่หายจาก DSS ไม่ส่งมาให้ผู้อื่น (DL114) | `devices:read` | shell |
| `/notifications` | แจ้งเตือน (alert อย่างเดียว — DL101 · ตาราง `Notifications` เป็นกล่องข้อความของแอปมือถือ ไม่แสดงบนเว็บ — DL105) | `alerts:view` | shell |
| `/audit-logs` | ประวัติการใช้งาน | `audit:view` | shell |
| `/settings` | ตั้งค่าระบบ (+ stream access ต่อ role) | `settings:manage` | shell |
| `*` | 404 | — | shell |

ไม่มี route `/sessions`, `/recordings`, `/devices/:id`, `/teams`, `/depots`, `/integration`, `/booking-jobs` และหน้าแผนก (DL53 — ตัดทั้งเมนูและโค้ด) · `/work-orders` เป็นหน้ารายการจริงแล้ว ไม่ redirect ไป `/evidence` (แก้ DL52) · การค้นวิดีโอรายกล้องอยู่ที่ `/evidence` ไม่ใช่ `/recordings` (DL59)

- ทุก route `lazy` + `HydrateFallback = LoadingSkeleton` (pattern เดิม) · `errorElement = RouteErrorPage`
- การเลือกหน้าจากเมนู/breadcrumb/ลิงก์ภายในและ `useAppNavigate` ใช้ View Transition เฉพาะเนื้อหา: หน้าเดิมจางออก 180 ms ก่อนหน้าใหม่เริ่มเผยตัว 420 ms รวม 600 ms พร้อมการเลื่อนและเบลอเล็กน้อย โดยคง shell เดิม; browser ที่ไม่รองรับใช้ CSS entrance จากโปร่งใสเต็มที่ และ reduced motion แสดงหน้าปลายทางทันที ครอบคลุมหน้าแผนที่และภาพสดโดยคง layout เต็มพื้นที่ ส่วนการกลับ `/login` และ animation สลับฟอร์ม Login ใช้พฤติกรรมเดิม
- ระหว่างโหลดใช้ skeleton ตามพื้นที่จริง: dashboard, ตาราง, แบบฟอร์ม, รายละเอียด, แผนที่/วิดีโอ และการเตรียม session/login; คง controls ที่มีอยู่และไม่แทนข้อมูลเดิมด้วย skeleton เมื่อ refetch เบื้องหลัง ตรวจซ้ำได้ด้วย `npm run verify:loading` และ `npm run verify:motion` ใน `client/` (Chrome และ Playwright ที่ติดตั้งไว้, ใช้ข้อมูลจำลอง)
- **ใช้ path จริงสำหรับ detail** (`/work-orders/:id`) — แทน `?open=<id>` dialog ของ reference เพื่อให้ deep link จาก alert / การแจ้งเตือน / Booking app ใช้ได้
- `RequirePermission` แสดงการ์ด "ไม่มีสิทธิ์" พร้อมรายชื่อ permission (พฤติกรรมเดิม)
- เมนู / route: `SUPER_ADMIN` เห็นทุกอย่าง (bypass) · role อื่นตาม permission — `ADMIN` (DL51) จึงไม่เห็น ประวัติการใช้งาน และ ตั้งค่าระบบ (เห็น 10 จาก 11 เมนู) และเปิด URL ตรงได้การ์ด "ไม่มีสิทธิ์" · ตารางเมนู × role อยู่ใน [`docs/design/2026-11-17-paper-ui-brief.md`](../design/2026-11-17-paper-ui-brief.md) §4.2
- **`TEAM_LEADER` ไม่มี web UI (DL47 · ทำแล้ว DL105)**: ไม่มี route `/mobile-only` — `AuthenticatedLayout` ใน `router.tsx` ครอบทุก route ด้วย `RequireAuth` → `WebRolesOnly` · role ของผู้ใช้ที่ login = `TEAM_LEADER` ⇒ แสดง `MobileOnlyPage` (`features/auth/`) เต็มจอแทนหน้าของทุก path (รวม deep link `/work-orders/by-booking/...`) โดยไม่ redirect · ไม่มี sidebar / เมนู / ระฆัง · `RealtimeProvider` ไม่เปิด socket ให้ role นี้ · ไม่ใช้การ์ด "ไม่มีสิทธิ์" เพราะผู้ใช้ไม่ได้ผิดสิทธิ์ แค่ใช้ผิดช่องทาง · ฝั่ง API endpoint ของเว็บตอบ 403 ให้หัวหน้าทีมอยู่แล้ว (allowlist `@TeamScoped` — Part 5 §5.4)

```mermaid
flowchart TB
  ROOT["/"] --> AUTH["RequireAuth"]
  AUTH -.->|"role TEAM_LEADER"| MOBONLY["MobileOnlyPage ทุก path<br/>ใช้งานผ่านแอปมือถือ"]
  AUTH --> SHELL["AppLayout<br/>Sidebar + Header + RealtimeProvider"]
  SHELL --> OV["ภาพรวม<br/>แดชบอร์ด"]
  SHELL --> OPS["ปฏิบัติงาน<br/>ภาพสดหลายจอ · ใบงาน · วิดีโอย้อนหลัง<br/>แผนที่ติดตาม · ประวัติเส้นทาง"]
  SHELL --> PPL["ผู้ใช้และสิทธิ์<br/>ผู้ใช้ระบบ · ผู้ใช้จาก Entra"]
  SHELL --> SYS["ระบบ<br/>แจ้งเตือน · ประวัติการใช้งาน · ตั้งค่าระบบ"]
  LOGIN["/login"] -.-> AUTH
```

### Navigation groups (`app/nav.ts`)

เมนู web มี **12 รายการ 4 กลุ่ม** เท่านั้น (DL53 · แทนเมนูหลัก Live + หลักฐาน ของ DL36 · DL111 เพิ่ม กล้องในระบบ)

| กลุ่ม | รายการ |
|---|---|
| ภาพรวม | แดชบอร์ด (`/`) |
| ปฏิบัติงาน | ภาพสดหลายจอ (`/live-wall`) · ใบงาน (`/work-orders`) · วิดีโอย้อนหลัง (`/evidence`) · แผนที่ติดตาม (`/tracking`) · ประวัติเส้นทาง (`/tracking/history`) |
| ผู้ใช้และสิทธิ์ | ผู้ใช้ระบบ (`/users`) · ผู้ใช้จาก Entra (`/entra-users`) |
| ระบบ | กล้องในระบบ (`/devices`) · แจ้งเตือน (`/notifications`) · ประวัติการใช้งาน (`/audit-logs`) · ตั้งค่าระบบ (`/settings`) |

- ไม่มีเมนู Live รายกล้อง (ใช้ ภาพสดหลายจอ หรือปุ่ม ดูสด ในหน้า ใบงาน) · ไม่มีเมนูจัดการ Bodycam (เพิ่ม / แก้ / ปลดระวาง — หน้า กล้องในระบบ ของ DL111 ดูรายการ + sync อย่างเดียว), ทีม, ฐาน/จุดชาร์จ, สถานะการเชื่อมต่อ, Tracking sessions, บันทึกวิดีโอรายกล้อง, งานจาก Booking, แผนก (DL53)
- สถานะการเชื่อมต่อ Booking เหลือแถบ stale (`BookingStaleBanner`) + alert ถึง `SUPER_ADMIN` ในหน้า แจ้งเตือน (DL53)

---

## 6.4 Screen List

| หน้าจอ | เนื้อหาหลัก | Data | Realtime |
|---|---|---|---|
| **แดชบอร์ด** | **ทำแล้ว (DL90; ปรับเป็นหน้าแสดงข้อมูลอย่างเดียว 2026-12-02)**: คำอธิบายใต้หัวข้อแสดงขอบเขตของข้อมูลแทนเวลาอัปเดตล่าสุด · MetricSummary กล้องทั้งหมด / ออนไลน์ / ออฟไลน์ / ไม่ทราบสถานะ / กำลังใช้งาน (เป็นข้อมูล ไม่เป็นลิงก์) · แผง กำลังใช้งานตอนนี้ (ระยะเวลาเดินบนหน้าจอ · ไม่มีปุ่มดูสดแม้กล้องออนไลน์และผู้ใช้มีสิทธิ์) · แผง ใบงานวันนี้ (รอเริ่ม / กำลังดำเนินการ / ปิดวันนี้ / ยกเลิก — ทุกสถานะเป็นตัวเลข ไม่เป็นลิงก์) · การใช้งาน 7 วัน (แท่ง SVG/CSS เวลาใช้งานรวมต่อวัน ไม่ใช้ echarts) · กล้องที่ใช้งานมากสุด 5 ตัว · เวลาใช้งานของกราฟและกล้องที่ใช้งานมากสุดแสดงเป็น ชม. + นาที (ปัดเป็นนาที · ต่ำกว่า 1 ชม. แสดงแค่นาที · นาทีเป็น 0 แสดงแค่ ชม.) · ไม่มีปุ่ม action ในเนื้อหาแดชบอร์ด รวมถึงรีเฟรชและลองอีกครั้ง · อัปเดตอัตโนมัติทุก 60 วินาที + debounce 2 วินาที + สุ่ม 0–2 วินาทีเมื่อได้ `session:*` / `workorder:changed` (แท็บที่ซ่อนอยู่ไม่ refetch จนกลับมา) + แถบเตือนเมื่อรีเฟรชเบื้องหลังล้มเหลวแต่มีข้อมูลเดิม; โหลดผิดพลาดครั้งแรกจะแจ้งว่าระบบลองโหลดใหม่อัตโนมัติ · `/` แทนรายการลิงก์สำหรับผู้มี `dashboard:view` (`features/dashboard/`). **รอ P3b**: session รอจับคู่ · match rate · สถานะรับข้อมูลใบงาน (POST ล่าสุด + backlog — DL46) · alert ล่าสุด (รอ P3b: alert กล้อง — หน้า แจ้งเตือน ทำแล้ว DL101) | `/dashboard/overview` | `session:*`, `workorder:changed` (`integration:status` มากับ P3b) |
| **แผนที่ติดตาม** | แผนที่ Leaflet + `leaflet.markercluster` · marker 3 สถานะ (online/offline/unknown — ค่าจาก snapshot ตอนเปิดหน้า, DL35) · marker จางเมื่อ fix เก่ากว่า `fixActiveSeconds` ของ snapshot · panel รายการกล้อง (ค้นหา + filter สถานะ) · คลิก = การ์ดกล้อง + ลิงก์ ประวัติเส้นทาง (เมื่อมี `tracking:history`) · `gps:batch` รวมแล้วใช้ทีละ 1 วินาที · snapshot poll ทุก 60 วินาทีเฉพาะตอน socket หลุด · reconnect ⇒ refetch · โหลดรายการกล้องไม่สำเร็จ ⇒ panel แสดงข้อความและปุ่มลองใหม่ ไม่แสดงว่าไม่มีกล้อง (DL132) — ที่มีใน P1 (`features/tracking/LiveMapPage.tsx`) · phase ถัดไปเพิ่ม: halo เมื่อมี session, filter ทีม / มีงาน, ทีม / WO ปัจจุบัน / Booking บนการ์ด และวงรัศมีสถานที่ Booking (P2 / P3a) · ปุ่ม ดูสด (`LiveStreamDialog` + talk — DL62 · P4) | `/tracking/positions` | `gps:batch` (ตำแหน่ง), `session:*` (P2) |
| **ใบงาน** (DL53) | ตารางใบงานจาก Booking · แท็บสถานะ (ทั้งหมด / รอเริ่ม / กำลังดำเนินการ / ปิดแล้ว / ยกเลิก) · คอลัมน์: ใบงาน (เลข WO + DO / SH) · รายการ (ชื่องาน · "ปฏิบัติงานจริง" `workWindow` หรือ "รอเริ่ม" + เวลาแผน · สถานที่) · ผู้ปฏิบัติงาน (ทีม / หัวหน้าตาม Booking) · **กล้องของใบงาน** (`cameras[]`: ชื่อกล้อง (ไม่มีชื่อ ⇒ รหัส) บรรทัดบน + สถานะบรรทัดล่าง · ปุ่ม **ดูสด** ในคอลัมน์เครื่องมือเมื่อออนไลน์ → `LiveStreamDialog` ที่หัวแสดงชื่อ / รหัสกล้อง + เลขใบงาน / ชื่องาน · ต้องมี `streaming:view-live` · ปุ่ม talk ใน dialog ต้องมี `streaming:talk` — DL62) · ปุ่ม **ดูประวัติเส้นทาง** (`tracking:history`) ⇒ `/tracking/history` ของกล้องตัวแรกที่อยู่ในระบบ ช่วง = `workWindow` (ยังไม่ check-out ⇒ ถึงตอนนี้) โหลดเส้นทางทันที · ยาวเกิน 35 วัน ⇒ 35 วันล่าสุด แต่ถ้า 35 วันนั้นไม่มีจุด (`GET /tracking/devices/:id/last-fix`) ⇒ 35 วันที่จบที่จุดล่าสุดในช่วงใบงาน · ไม่มี `workWindow` หรือไม่มีกล้องในระบบ ⇒ ปุ่มกดไม่ได้ + tooltip บอกเหตุผล · สถานะ (+ ป้าย NeedsReview) · ปุ่ม **ดูย้อนหลัง** (`playback:view` · เฉพาะใบที่ check-in แล้ว) เปิด `EvidencePlaybackDialog` ที่แสดงเฉพาะไฟล์ในช่วง `workWindow` (DL59) · filter ทีม, ช่วงเวลา, ต้องตรวจสอบ · ค้นหาเลข WO / Booking / DO / SH · คลิกแถว = `/work-orders/:id` · `VIEWER` เห็นตารางอย่างเดียว (ไม่มีปุ่ม) | `/work-orders`, `/streams/live`, `/work-orders/:id/sessions`, `/streams/recordings`, `/tracking/devices/:id/last-fix` | `workorder:changed`, `session:*` |
| **รายละเอียดใบงาน** | อ่านอย่างเดียว — Header: เลข, สถานะ (ตาม Booking), ป้าย NeedsReview + เหตุผล (ข้อมูลเท่านั้น), ปุ่มตาม `availableActions` (หมายเหตุ, ดูวิดีโอ — เปิด `EvidencePlaybackDialog` ของใบงาน เฉพาะช่วง `workWindow` · DL59) · **Booking Reference panel** (รวมเลข DO / SH — DL46) · Timeline (`events`) · Sessions (กล้อง, ช่วงเวลา, เหตุผลจบ) · แผนที่เส้นทางของช่วง WO · Recordings ในช่วงใบงาน + ปุ่มดูย้อนหลัง/Export MP4 · Match attempts (เหตุผลที่ระบบผูก session) · หมายเหตุ · ไม่มี link / unlink / void (DL33) | `/work-orders/:id` + sub-resources | `workorder:changed`, `session:*` |
| **Booking Reference Information** | (1) panel ใน WO detail: เลข/ชื่องาน, **เลข DO / SH** (DL46), สถานะ Booking (raw + canonical), **เวลา check-in / check-out** (เป็นตัวกำหนดสถานะใบงาน), กล้องที่ Booking ระบุ (`deviceRefs`), แผนเวลา, สถานที่, ทีม/หัวหน้าตาม Booking, `lastSyncedAt` (ได้รับข้อมูลล่าสุดเมื่อ) + ป้าย stale, ปุ่ม refresh เฉพาะเมื่อมี `refreshBooking` ใน `availableActions` (มี read API — DL46) · ไม่มีปุ่ม "ดูข้อมูลดิบ" และไม่มีหน้า `/booking-jobs` แยก (DL52, DL53) · mapping issue แจ้ง `SUPER_ADMIN` ด้วย alert รายวัน (ไม่มีหน้า integration — DL53) | `/work-orders/:id` | `integration:status` |
| **ประวัติเส้นทาง** | port HistoryPage: เลือกกล้อง + ช่วง เริ่ม–สิ้นสุด (วัน + เวลา Asia/Bangkok) ≤ 35 วัน ข้ามวันได้ (DL77 · เพดาน 35 วันตาม DL113 แทน 7 วันของ DL109) — ค่าเริ่มต้นทั้งวัน 00:00–24:00 · ช่องเป็นร่าง: โหลดเมื่อกด ดูเส้นทาง / ทั้งวัน / วันก่อน–ถัดไป (เลื่อนทั้งช่วง 24 ชม.) / เปลี่ยนกล้อง · ช่วงผิด (ไม่ครบ, สิ้นสุดก่อนเริ่ม, เกิน 35 วัน, เริ่มในอนาคต) กดดูไม่ได้ และขึ้นข้อความใต้ช่องที่ต้องแก้ (`aria-invalid` + `aria-describedby` · เริ่มว่าง / อนาคต ⇒ ช่องเริ่ม · ที่เหลือ ⇒ ช่องสิ้นสุด) · ช่องสิ้นสุดเลือกได้ไม่เกินเริ่ม + 35 วันและไม่เกินตอนนี้ · เลือกใบงาน ⇒ ช่องเป็นเต็มช่วงใบงาน (`workWindow` · ยังไม่ check-out ⇒ ถึงตอนนี้ · ตัดส่วนที่เก่ากว่า 3 เดือน) ช่วงที่พิมพ์ไว้ก่อนใช้กรองรายการใบงานเท่านั้น · เกิน 35 วันและมี `tracking:export` ⇒ ข้อความบอกให้ใช้ Export Excel (DL109) · ผู้มี `tracking:export` เห็นปุ่ม "Export ประวัติเส้นทาง" เต็มความกว้างแผง ใต้ปุ่ม ดูเส้นทาง / ล้างข้อมูล เสมอ และกดได้เสมอ แม้ยังไม่เลือกกล้องหรือช่วงเวลา (DL129) · ช่องที่แก้แล้วยังไม่โหลดขึ้น "ช่วงในช่องยังไม่ได้โหลด" · ใต้ช่องแสดง "ช่วงที่แสดง" (ช่วงที่โหลดจริง) เสมอ · กด ดูเส้นทาง ซ้ำบนช่วงเดิม = โหลดใหม่ (ลองใหม่ / ดูยอดล่าสุดของวันนี้) · แถวลำดับเหตุการณ์มีวันเมื่อช่วงคร่อมวัน และมีปีด้วยเมื่อช่วงคร่อมปี (DL113: ปีแสดงเฉพาะตอนคร่อมปี ทั้งแถวลำดับเหตุการณ์ บรรทัด ช่วงที่แสดง และเวลาจุดเริ่ม / จุดสิ้นสุด) · URL `?deviceId&from&to` · polyline + จุดหยุด + gap, timeline คลิกโฟกัส · คลิกหมุดเริ่ม / สุดท้าย / จุดแวะ ⇒ การ์ด popup กระชับ: ชื่อจุด + เวลา + lat/lon + ปุ่มคัดลอก (คลิกเส้นไม่เปิด popup) · แถวจุดแวะใน timeline มี lat/lon + ปุ่มคัดลอก (DL109) · ระยะทางรวมของช่วงที่เลือกในสรุป และระยะจากจุดแวะก่อนหน้า (จุดแวะแรกนับจากจุดเริ่ม) ในแถวจุดแวะ · gap แสดงระยะเส้นตรง · ระยะที่ข้ามช่วงไม่มีสัญญาณขึ้น `≈` (DL76) · ต่ำกว่า 1 กม. แสดงเป็นเมตร · **ไม่ refetch เอง** (ทุกคำขอถูก audit `VIEW_GPS_HISTORY`) — โหลดเฉพาะเมื่อผู้ใช้สั่ง (ปุ่ม / เปลี่ยนกล้อง) เท่านั้น · **ปุ่ม "Export ประวัติเส้นทาง" (DL106 · เป็นปุ่ม Export เดียวของหน้าตาม DL129)** เปิด dialog `GpsExportDialog`: เลือกกล้องหลายตัวแบบค้นหาได้ (`SearchSelect` + chip + ตัวนับ x / 30 · ครบ 30 เลือกเพิ่มไม่ได้ · ค่าเริ่มต้น = กล้องที่เลือกอยู่บนหน้า) · ช่วงวันและเวลาไทยด้วย `DateTimePicker` เริ่ม / สิ้นสุด เลือกได้ตั้งแต่ข้อมูลเก่าสุดที่เก็บ (3 เดือน) ถึงตอนนี้ · ค่าเริ่มต้น = ช่วงในช่องของหน้า (ใบงานหรือที่ผู้ใช้เลือก แม้ยังไม่กด ดูเส้นทาง · ช่องไม่ครบหรือกลับด้าน ⇒ ช่วงที่แสดงอยู่ · ไม่มีทั้งคู่ ⇒ ว่างให้เลือกใน dialog · เริ่มปัดลง / สิ้นสุดปัดขึ้นเป็นนาที) ส่ง `startAt` / `endAt` (DL109) · ปุ่ม สร้างไฟล์ ⇒ แถบความคืบหน้า (poll รายการ `GET /tracking/exports` ทุก 2 วินาทีระหว่างที่มีแถว รอคิว / กำลังสร้าง ผ่าน hook `useMyGpsExports` ที่ฟอร์มกับรายการใช้ร่วมกัน) ⇒ ปุ่ม ดาวน์โหลด · ระหว่างที่ไฟล์ของตัวเองยัง รอคิว / กำลังสร้าง ปุ่ม สร้างไฟล์ ถูกปิดพร้อมข้อความ "มีไฟล์ที่กำลังสร้างอยู่ รอให้เสร็จก่อน" ข้างปุ่ม (POST ที่ถูกปฏิเสธ 409 ก็นับ rate limit `gps-export` · ถ้ารายการยังไม่ทันเห็นงานที่ค้าง server ยังตอบ 409 และฟอร์มแสดง error นั้นตามเดิม) · ส่วน ไฟล์ของฉัน (24 ชม.) (`GpsExportList`) แสดงรายการสถานะ (รอคิว / กำลังสร้าง x% / พร้อม / ไม่สำเร็จ + เหตุผล / หมดอายุ) พร้อมปุ่มดาวน์โหลดของรายการที่พร้อม รายการสูงไม่เกิน 14rem เกินนั้นเลื่อนดูในกรอบ · ปิด dialog ได้ระหว่างสร้างไฟล์ · error ไทยจาก server แสดงในฟอร์ม · i18n th + en · ไม่มีเมนูใหม่ · phase ถัดไปเพิ่ม: แถบ session/WO บน timeline (P2) · ตัด road-match | `/devices`, `/tracking/devices/:id/history`, `/tracking/exports*` | — |
| **วิดีโอย้อนหลัง (Evidence)** — หน้า หลักฐาน เดิมเปลี่ยนชื่อ (DL53) · ค้นรายกล้อง (DL59) | (1) เลือกกล้องและช่วงวันที่จาก dropdown โดยเลือกวันเริ่มต้นก่อนจึงเลือกวันสิ้นสุดได้ วันสิ้นสุดต้องไม่ก่อนวันเริ่มต้น (เลือกวันเดียวได้) ได้1–30วัน ภายใน30วันล่าสุด (DL87) · ข้ามเที่ยงคืนแล้ววิดีโอของวันก่อนเล่นต่อ · ไฟล์ MP4 ที่ได้ภาพไม่ครบช่วงแสดงความยาวจริงเทียบกับที่ขอ (DL132) → (2) รายการเลื่อนได้และ timeline แสดงทุก segment ในช่วงวันที่เสมอ: วันที่แยกจากช่วงเวลา `HH:mm:ss – HH:mm:ss` + ระยะเวลา + ปุ่มรหัสใบงานและเวลาส่วนที่ทับ `workWindow` ของกล้อง (หลายใบได้) หรือ "นอกช่วงใบงาน" เมื่อโหลดใบงานสำเร็จแล้ว · กดปุ่มรหัสใบงานในการ์ดเพื่อเลือกช่วงปฏิบัติงาน โดยยังแสดงไฟล์ทั้งหมดและรอกด ดูย้อนหลัง จึงเล่น · ไม่มีสิทธิ์/กำลังโหลด/โหลดใบงานล้มเหลว ไม่สรุปว่าอยู่นอกช่วงใบงาน และไม่ปิดกั้นการดูวิดีโอ → (3) เลือกใบงานด้านบนจากชื่อ/เลขเพื่อดูเฉพาะเวลางานที่ทับวันที่และขอบวิดีโอที่มี (อาจคร่อมหลายไฟล์) หรือกดรายการ/timeline เพื่อเลือกเต็ม segment และล้างใบงาน แล้วกด ดูย้อนหลัง จึงเล่น (เพดานระบบ36ชม.; ใบงานยาวกว่าเพดานให้เลือกไฟล์ทีละช่วง) · เลือกใหม่แล้ววิดีโอเดิมยังเล่นต่อจนกดยืนยัน · ปุ่ม ปิดวิดีโอ ใต้ภาพ หยุด session และคงกล้อง/วัน/ช่วงที่เลือกไว้ · ไม่มีช่องเวลาเริ่ม–สิ้นสุดในตัวกรองวัน · MP4 เปิด dialog ให้เลือกเวลาเริ่ม–สิ้นสุดภายในช่วงที่เลือก, สรุปวัน เวลา และความยาวที่เลือกไว้ด้วยกัน โดยสรุปเปลี่ยนตามเวลาที่แก้ไข แล้วจึงยืนยันส่งคำขอ; ตรวจขอบ/ลำดับเวลาและ policy `GET /evidence-exports/policy` (120 นาที); poll สถานะทุก2วินาทีและขอ ticket เมื่อพร้อม (DL88) · เปลี่ยนกล้อง/ช่วงวันที่ล้างใบงานและ player (กลับช่วงเดิมไม่คืนใบงาน); เปลี่ยนกล้อง/ช่วงวันที่/ใบงาน/segment ล้างสถานะดาวน์โหลด ไม่ยกเลิก job ที่ server · เลือก/retry ใบงานไม่โหลดรายการใหม่หรือหยุด player · toast error/หมดอายุบน player มีปุ่มลองใหม่/เล่นอีกครั้ง · ยกเลิก dialog ดาวน์โหลดไม่สร้าง export และคืน keyboard focus; retry export จำช่วงย่อยที่ยืนยันล่าสุด · alert `RECORDING_OUTSIDE_WORK` ลิงก์มาหน้านี้พร้อมกล้อง+วัน | `/devices`, `/work-orders?deviceId=`, `/streams/recordings`, `/streams/playback`, `/evidence-exports*` | `stream:status` |
| **dialog ดูวิดีโอของใบงาน** (`EvidencePlaybackDialog` — จากหน้า ใบงาน / รายละเอียดใบงาน · DL59) | เลือกกล้อง (กล้องจาก sessions ของใบงาน + กล้องใน `DeviceRefs` ที่ไม่มี session · `evidenceCameras`) + บรรทัด "ใช้ในใบงานนี้" (ช่วง session ของกล้อง) · panel เฉพาะไฟล์ที่ทับ `workWindow` (ส่วนที่อยู่นอกช่วงตัดออก) · ปรับช่วงได้เฉพาะใน `workWindow` (≤ 24 ชม.) → ดูย้อนหลัง / ดาวน์โหลด MP4 · เปิดได้เฉพาะใบที่ check-in แล้ว | `/work-orders/:id/sessions`, `/streams/recordings?workOrderId=`, `/streams/playback`, `/evidence-exports*` | `stream:status`, `workorder:changed` |
| **ภาพสดหลายจอ** (live wall — DL53 แทนเมนู Live ของ DL36) | port ทั้งหน้า (1/4/6/9/16, drag-drop, slot ใน URL, talk) · รายการกล้องจัดกลุ่มตามทีม · สถานะกล้องดึงตอนเปิดหน้า (DL35) · เป็นทางเดียวที่ดูวิดีโอของกล้องที่ไม่มีใบงาน — ภาพสดเมื่อออนไลน์ ไม่มีย้อนหลังรายกล้อง (DL53) | `/streams/*`, `/devices` | `stream:status` |
| **กล้องในระบบ** (`/devices` — DL111, spec `docs/superpowers/specs/2026-12-10-devices-page-design.md`) | header: คำอธิบาย "รายชื่อกล้องในระบบ และสถานะว่าพร้อมใช้งานหรือไม่" (ไม่บอกรอบ sync / เวลาล่าสุด) + ปุ่ม **Sync รายการกล้อง** (`org:manage` เท่านั้น) ⇒ แถบผล (ปิดได้): จำนวนที่ DSS ส่งมา, เพิ่มใหม่ / อัปเดต / หายจาก DSS / กลับมา / ข้าม พร้อมรหัสกล้อง (≤ 8 + "และอีก N") และเหตุผลที่ข้าม · DSS ส่งไม่ครบ ⇒ เตือนว่ารอบนี้ไม่ระบุกล้องที่หาย · ผิดพลาด ⇒ แถบแดงพร้อมข้อความ server · แท็บพร้อมตัวเลข ทั้งหมด / ออนไลน์ / ออฟไลน์ / ไม่ทราบสถานะ / หายจาก DSS (แท็บสุดท้ายแสดงเมื่อมี) + อายุของสถานะเดินต่อตามเวลาจริง และเมื่อโหลดซ้ำไม่สำเร็จมีแถบเตือนว่าแสดงข้อมูลล่าสุดที่มี (DL132) · ค้นหา รหัส / ชื่อ / serial / รหัส DSS (ฝั่ง client, 50 แถวต่อหน้า · แท็บกับคำค้นอยู่ใน URL `?status=online|offline|unknown|missing&q=` แบบหน้า ใบงาน · แท็บว่างบอกว่า "ไม่มีกล้อง…ตอนนี้" · ค้นไม่เจอมีปุ่ม ล้างคำค้นหา) · คอลัมน์ รหัส (+ ป้ายสถานะเครื่องที่ไม่ใช่ใช้งาน), ชื่อ, สถานะ (`DeviceStateBadge` · บอกอายุเฉพาะเมื่อสถานะเก่ากว่า 2 นาที หรือ "DSS ไม่ตอบ แสดงสถานะล่าสุดในระบบ" · หายจาก DSS ตั้งแต่), GPS ล่าสุด, รุ่น · Serial, ดูสด (`LiveStreamDialog` แบบเดียวกับหน้า ใบงาน: แผนที่ + ตำแหน่งล่าสุดจาก `WorkOrderLiveCameraLocation` (ต้องมี `tracking:view`) + talk · online + ไม่ปลดระวาง · `streaming:view-live` · ปุ่มที่กดไม่ได้บอกเหตุผล ออฟไลน์ / ไม่ทราบสถานะ / ปลดระวาง) · sync ซ้อน (409) แสดงแถบเตือนสีเหลือง ไม่ใช่ล้มเหลว · ไม่มีเพิ่ม / แก้ / ลบ / ปลดระวาง | `GET /devices` ทุกหน้า (`pageSize=100`) · `POST /devices/sync` | refetch เมื่อได้ `tracking:camera-status-changed` / `workorder:camera-status-changed` (debounce 800 ms), ทุก 60 วิ และหลัง sync · ผล sync แสดงเป็น toast (สำเร็จ = เขียว, มีกล้องหาย / รายการไม่ครบ / กำลัง sync อยู่ = เหลือง, ล้มเหลว = แดง) |
| **ผู้ใช้ระบบ** | port `/users` (ตัด company / แผนก) + role-permission matrix + ระงับบัญชี · **`ADMIN` (DL51)**: ไม่เห็นบัญชี `SUPER_ADMIN` ในรายการเลย (server ไม่คืน — DL55) · ปุ่มต่อแถวตาม `availableActions` · dropdown บทบาทไม่มี `SUPER_ADMIN` · matrix: คอลัมน์ `SUPER_ADMIN` ล็อก, ช่อง `reservedPermissions` ล็อกในคอลัมน์ role อื่น, ผู้ไม่มี `roles:manage` เห็นแบบอ่านอย่างเดียว (ไม่มีปุ่มบันทึก) · **รหัสพนักงาน (DL105)**: ฟอร์มสร้าง / แก้ไขมีช่อง "รหัสพนักงาน" (`bookingEmployeeRef` · ไม่บังคับ) แสดงเมื่อเลือกบทบาท `TEAM_LEADER` หรือบัญชีบทบาทอื่นมีค่าค้างอยู่ · เลือกบทบาทอื่นให้บัญชีที่มีค่า ⇒ ซ่อนช่องนี้ และบอกใต้ช่องบทบาทว่าบันทึกแล้วรหัสจะถูกล้าง (DL133) · ตารางแสดงป้ายเตือน "ยังไม่ผูกรหัสอ้างอิง Booking" ที่แถว `TEAM_LEADER` ที่ไม่มีค่า · ซ้ำ ⇒ ข้อความ `EMPLOYEE_REF_TAKEN` จาก server · หน้า ผู้ใช้จาก Entra ไม่มีช่องนี้ (ใส่ทีหลังที่หน้านี้) · **แอปหัวหน้าทีม (DL116)**: ช่องเดิมเปลี่ยนชื่อเป็น "รหัสอ้างอิง Booking" และเพิ่มช่อง "รหัสพนักงาน" (`employeeCode` · ทุก role · ใช้ยืนยันตัวตนคู่กับเบอร์โทร) · บทบาท `TEAM_LEADER` ไม่มีช่องรหัสผ่าน (หัวหน้าทีมตั้งเองในแอป) · แผง "คำขอเปิดใช้งาน" ในแท็บ "คำขอ" (DL126 · `users:manage` · ชื่อ, รหัสพนักงาน, เบอร์แบบปิดบาง, เครื่อง, เวลา · อนุมัติ / ปฏิเสธ (ปฏิเสธมี confirm) · ซ่อนเมื่อไม่มีคำขอ) · ป้ายในคอลัมน์บทบาทจาก `mobileAccess`: สถานะก่อน 1 ป้าย ใช้งานแอปแล้ว (N เครื่อง · `active`) / ยังไม่ผูกเครื่อง (`unbound`) / รอเปิดใช้งาน (`pending`) (DL125) แล้วตามด้วย มีคำขอเปิดใช้งาน, ผูกเครื่องใหม่ / กู้รหัสผ่านเอง (ภายใน 7 วัน + เวลา), การกู้บัญชีเองถูกล็อก · เมนูแถว "รีเซ็ตการเข้าใช้" (confirm) และ "ปลดล็อกการกู้บัญชีเอง" ตาม `availableActions` · **DL127** เมนูแถว "มือถือที่ผูก" (action `manage-devices`, ก่อน รีเซ็ตการเข้าใช้) เปิด `UserDevicesDialog`: ตารางเครื่องที่ยังผูกจาก `GET /users/:id/devices` (query `['user-devices', id]`; ชื่อเครื่อง หรือชื่อระบบเมื่อไม่มีชื่อ, ระบบ, ผูกเมื่อ, ใช้งานล่าสุด, ป้าย PIN ถูกล็อก / ปิดแจ้งเตือน) ปุ่มยกเลิกต่อแถว ⇒ confirm destructive ⇒ `DELETE /users/:id/devices/:deviceId` ⇒ toast + refetch รายการ + invalidate `['users']` (ล้มเหลว ⇒ toast ข้อความจาก server แล้ว refetch) · `UsersRealtimeBridge` ใน `AppLayout` (เฉพาะ `users:manage`) เมื่อได้ `users:activation-requested` ขึ้น toast ชื่อ · รหัสพนักงาน · เครื่องของผู้ขอทุกครั้ง (`request` ปุ่ม ดูคำขอ ไป `/users` · `resend` ปุ่ม ดูรายการ ไป `/notifications`) แล้ว refetch (DL123) · แบบหน้าจอ [`docs/design/2026-11-17-paper-ui-brief.md`](../design/2026-11-17-paper-ui-brief.md) §5.5–5.7 | `/users`, `/roles`, `/users/activation-requests` | `session:revoked`, `users:activation-requested` |
| **ผู้ใช้จาก Entra** (DL53) | port `EntraUsersPage` ของ reference: ตารางผู้ใช้จาก Microsoft Entra เทียบกับบัญชีในระบบ (สถานะ อัปเดตได้ / ผูกแล้ว / ยังไม่มีบัญชี / ขัดแย้ง · ตัวกรอง "เฉพาะที่ยังไม่มีบัญชี") · ปุ่มอัปเดตข้อมูลจาก Entra (`sync-entra` — dry run ก่อนแล้วยืนยัน · ตัวเลือกจับคู่ด้วย username) · **สร้างบัญชี**จากแถวที่ยังไม่มีบัญชี: ทีละรายการ (ฟอร์มผู้ใช้ที่เติมค่าจาก Entra) หรือเลือกหลายรายการ ≤ 50 แล้วกำหนดบทบาทเดียวกัน · `ADMIN` เลือกบทบาท `SUPER_ADMIN` ไม่ได้ (DL51) · ไม่ได้ตั้งค่า Graph ⇒ แสดงข้อความ env ที่ขาด | `/users/entra-directory`, `/users/sync-entra`, `POST /users`, `/roles` | — |
| **แจ้งเตือน** (`/notifications` — DL101) | **ทำแล้ว**: alert อย่างเดียว (กล่องข้อความ `Notifications` ของ P5 อยู่ในแอปมือถือ ไม่อยู่บนเว็บ — DL105) · แท็บ ใหม่ / รับทราบแล้ว / ปิดแล้ว ใน URL `?status=1\|2\|3` (ค่าอื่น ⇒ ใหม่) + `?page=` (เปลี่ยนแท็บ ⇒ ล้าง page · หน้าเกินหน้าสุดท้ายหลัง refetch ⇒ ถอยไปหน้าสุดท้าย) · ตัวเลขบนแท็บ ใหม่ / รับทราบแล้ว จาก `/alerts/counts` · แต่ละรายการ: ไอคอน + `StatusBadge` ความรุนแรง (วิกฤต = destructive · คำเตือน = warning · ข้อมูล = info) · หัวข้อ · ข้อความ · กล้อง (รหัส · ชื่อ ไม่เป็นลิงก์) · เวลาเกิด · บรรทัด รับทราบโดย / ปิดโดย / ระบบปิดเอง · ปุ่มตาม `availableActions` เท่านั้น (`VIEWER` ไม่เห็นปุ่ม): รับทราบ ส่งทันที · ปิดเรื่อง เปิด dialog ยืนยัน (หัวข้อ alert ตัวหนา + "ปิดแล้วเปิดคืนไม่ได้ …" — Q77) · ระหว่างส่งปุ่มของแถวนั้น `aria-disabled` + spinner · สำเร็จ / ผิดพลาด ⇒ toast (ข้อความจาก server) + refetch รายการและตัวเลข · 20 รายการต่อหน้า · skeleton รูปแถว · empty ต่อแท็บ · จอแคบปุ่มลงบรรทัดใหม่ · **แท็บ คำขอ** (`?status=requests` ต่อจาก ปิดแล้ว · `AlertRequests` · เฉพาะ `users:manage` ผู้อื่นเปิด URL นี้ ⇒ แท็บ ใหม่ · badge สีแดงนับคำขอทุกแบบ · ไม่มีคำขอ ⇒ "ไม่มีคำขอที่รอดำเนินการ" · DL130 เดิมเป็นแผงเหนือแท็บ): **คำขอเปิดใช้งานแอปมือถือ** (`ActivationNotices` · DL123): แผง รออนุมัติ (ชื่อ · รหัสพนักงาน · เครื่อง · เวลา + ปุ่ม ไปหน้าอนุมัติ ไป `/users`) และแผง ขอรหัสใหม่ รอยืนยันรหัส (ไม่มีปุ่ม หายเองเมื่อยืนยันรหัสหรือรหัสหมดอายุ) จาก `GET /users/activation-requests` (`data` / `awaitingCode`, poll 60 วินาที) · ไม่มีรายการ ⇒ ไม่แสดง · **ระฆังบน header** (`AlertBell` ผู้มี `alerts:view`): กดแล้วเปิด dropdown "รายการแจ้งเตือนระบบ" (`AlertInbox` โหลดเมื่อเปิด): คำขอที่ระฆังนับรวม (เฉพาะ `users:manage`) แล้วตามด้วย alert ใหม่ล่าสุด 5 รายการ เลื่อนดูได้ (ไอคอน + ป้ายความรุนแรง · เวลา · หัวข้อและข้อความไม่เกิน 2 บรรทัด · ป้ายกล้องเมื่อมีกล้อง · สูงตามข้อมูล) · กดรายการ alert หรือ "ดูการแจ้งเตือนทั้งหมด" ⇒ `/notifications?status=1` · ไม่มีปุ่มรับทราบ / ปิดเรื่องใน dropdown · จุดตัวเลข = `counts.new` + (ผู้มี `users:manage`) จำนวน `data` + `awaitingCode` ของคำขอเปิดใช้งาน (`99+`) · 0 ⇒ ไม่มีจุด · sidebar ไม่มีตัวเลข · **`AlertRealtimeBridge`** ใน `AppLayout`: `alert:new` ⇒ toast (ปุ่ม "ดู") + invalidate `['alerts']` · `alert:changed` ⇒ invalidate (debounce 500 ms) · เชื่อมต่อกลับ ⇒ invalidate · ตัวเลข poll ทุก 60 วินาที | `/alerts`, `/alerts/counts`, `/alerts/:id/ack`, `/alerts/:id/resolve` | `alert:new`, `alert:changed` |
| ประวัติการใช้งาน, ตั้งค่าระบบ | port (audit log · settings + stream access ต่อ role) · ค่าที่คนอื่นแก้แสดงทันทีที่โหลดใหม่ ยกเว้นช่องที่กำลังพิมพ์ค้าง (DL132) | | |
| **ใช้งานผ่านแอปมือถือ** (`MobileOnlyPage` — ไม่มี route ของตัวเอง แสดงแทนทุก path) | **ทำแล้ว (DL105)** สำหรับ `TEAM_LEADER` ที่ login web (DL47): หัวข้อ "ใช้งานผ่านแอปมือถือ" + คำอธิบายสั้น (บัญชีหัวหน้าทีมดูภาพสดกล้องของทีมและรายละเอียดใบงานในแอป) + ปุ่มออกจากระบบ (logout flow เดียวกับ header — `useLogout`) · ใช้ shell ของหน้า login (การ์ด + ปุ่มภาษา / ธีม) · ไม่มีเมนู ไม่มีข้อมูลงาน · i18n th/en | `/auth/me`, `/auth/logout` | — (ไม่เปิด socket) |

---

## 6.5 Component Reuse Strategy

รหัสตั้งค่ารหัสผ่านของผู้ใช้เว็บ (DL117): ฟอร์ม เพิ่ม/แก้ไข ผู้ใช้ มีช่องรหัสผ่านเฉพาะ role `SUPER_ADMIN` · role เว็บอื่นแสดงคำอธิบายแทนช่อง (บัญชีที่เพิ่มจาก Entra ไม่แสดง) · สร้างสำเร็จแล้วได้ `setupCode` ⇒ ฟอร์มเปลี่ยนเป็น `SetupCodeDialog` (รหัส `XXXX-XXXX` + วันหมดอายุ + ปุ่มคัดลอก + คำเตือนว่าแสดงครั้งเดียว · ปิดด้วย Esc / คลิกนอกไม่ได้ ปิดได้ทางปุ่ม "บันทึกรหัสแล้ว" เท่านั้น) · เมนูแถว "ออกรหัสตั้งค่ารหัสผ่าน" (action `issue-setup-code`) ⇒ confirm ⇒ dialog เดียวกัน · badge "รอตั้งรหัสผ่าน" (+ "หมดอายุ …") / "รหัสตั้งค่าหมดอายุ" จาก `passwordSetup` · ฟอร์ม `SetupPasswordForm` ภายในการ์ดหน้า `/login`: ชื่อผู้ใช้ + รหัสตั้งค่า + รหัสผ่านใหม่ + ยืนยัน (ตรวจช่องว่าง ยาว ≥ 10 และตรงกันฝั่ง client) ⇒ สำเร็จสลับกลับฟอร์ม Login พร้อมเติมชื่อผู้ใช้และโฟกัสช่องรหัสผ่าน โดยไม่เปลี่ยน URL; ลบหน้าแยก `/setup-password` แล้ว · 400 แสดงข้อความของ server · 429 แสดง "ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่" · หน้า login มีปุ่ม "ลืมรหัสผ่าน / มีรหัสตั้งค่า" เมื่อเปิด password login · คำขอรหัส (DL124): ใต้ฟอร์ม `SetupPasswordForm` มีปุ่ม "ขอรหัสตั้งค่าจากผู้ดูแลระบบ" ที่ส่งชื่อผู้ใช้ในช่อง (ว่าง ⇒ เตือนให้กรอกก่อน) แล้วแสดงข้อความกลาง ๆ ว่าส่งคำขอแล้ว ถ้าชื่อผู้ใช้ถูกต้องผู้ดูแลจะเห็น · 429 ⇒ "ส่งคำขอหลายครั้งเกินไป" · หน้า ผู้ใช้ระบบ มีแท็บ "คำขอ" (DL126 · `?tab=requests` · เฉพาะ `users:manage` · badge สีแดงนับคำขอเปิดใช้งาน + คำขอรหัสตั้งค่า · ไม่มีคำขอ ⇒ "ไม่มีคำขอที่รอดำเนินการ") ซึ่งรวมแผง `ActivationRequestsPanel` และแผง `SetupCodeRequestsPanel` "คำขอรหัสตั้งค่ารหัสผ่าน (n)" (poll 60 วินาที) · แท็บ ผู้ใช้ ไม่มีแผงคำขอด้านบนแล้ว · ลิงก์ ดูคำขอ ของ toast, ไปหน้าอนุมัติ และ ไปหน้าผู้ใช้ระบบ ไปที่ `/users?tab=requests` · `?tab=roles` เปิดแท็บ บทบาทและสิทธิ์ · ค่า `tab` ที่ไม่มีสิทธิ์ ⇒ แท็บ ผู้ใช้ ปุ่ม ออกรหัสตั้งค่า (confirm แล้วเปิด `SetupCodeDialog`) และ ไม่ดำเนินการ (confirm) · แถวผู้ใช้มี badge "ขอรหัสตั้งค่า" · `UsersRealtimeBridge` ขึ้น toast เมื่อได้ `users:setup-code-requested` · กระดิ่งของผู้มี `users:manage` บวกจำนวนคำขอ และหน้า `/notifications` แท็บ คำขอ มีแผง `SetupCodeRequestNotices` "คำขอรหัสตั้งค่ารหัสผ่านรอผู้ดูแล (n)" ปุ่ม ไปหน้าผู้ใช้ระบบ ต่อจากแผงคำขอเปิดใช้งาน

เปลี่ยนรหัสผ่านเอง (DL121): เมนูผู้ใช้ใน header มี "เปลี่ยนรหัสผ่าน" (ไอคอน KeyRound) เหนือ "ออกจากระบบ" เฉพาะเมื่อ `user.hasPassword === true` (บัญชี Microsoft ที่ไม่มีรหัสไม่เห็น) · `ChangePasswordDialog` (`features/auth/`): รหัสผ่านปัจจุบัน / ใหม่ (10–200 ตัว) / ยืนยัน · ใหม่ต้องไม่เท่ารหัสเดิม (ฝั่ง client) · ปิดไม่ได้ระหว่างส่ง · รหัสเดิมผิด ⇒ ข้อความใต้ช่อง ล้างช่องแล้วโฟกัส · 423 / error อื่น ⇒ ข้อความ server ด้านบน · สำเร็จ ⇒ `signOutLocally` แล้วไป `/login` พร้อมชื่อผู้ใช้ใน state และแจ้ง "เปลี่ยนรหัสผ่านแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่" · `session:revoked` เลือกข้อความจาก `code` (`password-changed` ⇒ `auth.passwordChanged`, `password-setup` ⇒ `auth.passwordSetup` "ตั้งรหัสผ่านใหม่ด้วยรหัสตั้งค่าแล้ว เข้าสู่ระบบด้วยรหัสผ่านใหม่" ทั้งสองแบบแสดงเป็นแถบปกติ ไม่ใช่สีแดง, อื่น ๆ ⇒ `auth.sessionRevoked`) · หน้า login: 429 จากการเข้าสู่ระบบด้วยรหัสผ่าน ⇒ "ลองเข้าสู่ระบบหลายครั้งเกินไป รอสักครู่แล้วลองใหม่" (ไม่ใช่ "เชื่อมต่อระบบไม่ได้") · `signOutLocally` เก็บชื่อผู้ใช้ไว้ใน notice (`AuthNotice.username`) หน้า login จึงกรอกชื่อผู้ใช้ไว้ให้ไม่ว่า event หรือ 204 มาก่อน และในแท็บอื่นด้วย (ใช้ `state.username` ก่อนถ้ามี)

ผู้ใช้เปลี่ยนระหว่างเปิดแท็บค้าง: refresh token เป็น cookie ที่ทุกแท็บใช้ร่วมกัน แท็บของบัญชีเดิมจึงอาจได้ token ของบัญชีที่เข้าสู่ระบบทีหลังจากอีกแท็บ · `apiClient` จำ id ผู้ใช้ของทุกคำขอ และเทียบกับผู้ใช้ปัจจุบันก่อนส่งซ้ำหลัง 401 · ผู้ใช้เดิม ⇒ ส่งซ้ำด้วย token ใหม่ตามปกติ · คนละบัญชี ⇒ ไม่ส่งคำขอเดิมซ้ำ (error code `ERR_ACCOUNT_CHANGED` ⇒ "บัญชีที่ใช้ในแท็บนี้เปลี่ยนไปแล้ว ระบบจึงไม่ทำรายการนี้") ล้าง query cache แล้วแท็บใช้บัญชีใหม่ต่อ · `RequireAuth` ใช้ id ผู้ใช้เป็น `key` หน้า ฟอร์ม dialog และ socket ของบัญชีเดิมจึงถูกทิ้งแล้วเริ่มใหม่ทั้งหมด · แจ้ง "มีการเข้าสู่ระบบเป็น {username} ในอีกแท็บ แท็บนี้จึงเปลี่ยนเป็นบัญชีนั้น ข้อมูลที่ยังไม่บันทึกถูกยกเลิก" (`auth.accountSwitched`) · ก่อน access token ของแท็บเดิมหมดอายุ (15 นาที) แท็บนั้นยังทำงานในชื่อบัญชีเดิม

หน้าผู้ใช้ระบบมีคอลัมน์เบอร์โทร (ว่างแสดง `—`) · ช่องชื่อผู้ใช้ ชื่อ นามสกุล และอีเมลแก้ได้เมื่อยังไม่เชื่อม Microsoft แม้มีอีเมล ส่วนบัญชีที่เชื่อมแล้วและฟอร์มเพิ่มจาก Entra ยังคง disabled พร้อมเหตุผล ("มาจาก Entra แก้ได้ที่ Entra เท่านั้น" — DL122) · เปลี่ยนชื่อบัญชีตนเองแล้ว header แสดงชื่อใหม่ทันที · dropdown บทบาทในฟอร์มเพิ่ม/แก้ไขและเพิ่มจาก Entra หลายบัญชีกรอง `SUPER_ADMIN` สำหรับผู้ที่ไม่ใช่ `SUPER_ADMIN` และแยก cache ตามผู้เรียก (DL83) · บัญชีตัวเองเปลี่ยนบทบาทไม่ได้ ช่องบทบาทถูกล็อกพร้อมเหตุผล · หัวหน้าทีมต้องมีเบอร์โทร แถวที่ยังไม่มีเบอร์มีป้าย "ยังไม่มีเบอร์" · ชื่อผู้ใช้จาก Microsoft แก้ได้เมื่อใช้ไม่ได้ (สั้นหรือยาวเกิน มีอักขระต้องห้าม หรือซ้ำ) · ผูกบัญชีจากหน้า ผู้ใช้จาก Entra แล้วเปิด SSO ให้ด้วย ส่วนการ sync หลายบัญชีพร้อมกันยังไม่เปิด SSO · รหัสผ่านทุกฟอร์มยาวอย่างน้อย 10 ตัวอักษร (`features/auth/passwordRules.ts`) (DL132)

กติกาหน้าจอที่ใช้ทุกหน้า (DL132): กดหรือปิดข้อความแจ้งเตือน (toast) ไม่ปิด dialog ที่เปิดอยู่ (`components/ui/dialog.tsx`) · dropdown ที่โหลดตัวเลือกไม่สำเร็จแสดงข้อความและปุ่มลองใหม่ (`OptionsLoadError`) ไม่แสดงเป็นรายการว่าง · รายการแบ่งหน้าที่หน้าสุดท้ายว่างลงให้ถอยไปหน้าที่ยังมีข้อมูล

| ระดับ | Component | ที่มา | การกระทำ |
|---|---|---|---|
| Tokens & base CSS | `tailwind.css`, `tailwind.config.cjs`, `global.css` (`.tracking-marker*`, `.route-*`, `.stream-stage`, `.voice-pill*`, `.branched-nav*`) | reference | copy · ลบ `.nwl-*` prefix เก่า · ลบ font ที่ไม่ใช้ |
| Primitives | `components/ui/*` (button, dialog, dropdown-menu, search-select, table, tabs, field, form-field, confirm-dialog, skeleton, sonner …) | reference | copy ทั้งชุด · ใช้ toast ระบบเดียว (sonner) |
| Composites | `components/command-center/*` | reference | copy · `DeviceIdentity` ปรับให้แสดงทีม |
| Shell | AppLayout, AppHeader, AppSidebar, BranchedNav, Breadcrumb, ThemeToggle, LanguageSwitcher | reference | copy · nav ใหม่ |
| Infra | apiClient, apiError, authEndpoints, socket, realtimeUrl, RealtimeProvider, authStore, msalClient | reference | copy |
| Feature-level port | StreamPlayer, LiveStreamDialog, live wall, talk, evidence (`EvidencePage` + export flow), HistoryPage, useLivePositions/liveMerge, `EntraUsersPage` + `entraSync` / `entraBulk` (DL53) | reference | port + ตัด dashcam / vehicle / company / แผนก |
| ใหม่ | `status/*Badge`, `booking/BookingJobCard`, `BookingStaleBanner`, `SessionTimeline`, `WorkOrderTimeline`, `MarkerCluster`, `usePermission()` | — | เขียนใหม่ตาม DESIGN.md |

### Status → tone (ไว้ที่ `components/status/` ที่เดียว)

| ค่า | Tone (`StatusBadge`) | ข้อความ (th) |
|---|---|---|
| Device online / offline / unknown | success / neutral / warning (`StatusTone` ไม่มีค่า `unknown` — DL74 · `components/status/deviceStateTone.ts`) | ออนไลน์ / ออฟไลน์ / ไม่ทราบสถานะ |
| WO Planned / Open / Closed / Cancelled | neutral / info / success / neutral | รอเริ่ม / กำลังดำเนินการ / ปิดแล้ว / ยกเลิก |
| Session open / closed / awaiting / no team | info / neutral / warning / warning | กำลังใช้งาน / สิ้นสุด / รอข้อมูลใบงาน / กล้องยังไม่ผูกทีม |

กติกาจาก `client/DESIGN.md` ที่ต้องรักษา: สีคู่ข้อความเสมอ · cobalt เฉพาะ action/selection/link/focus · 1 primary action ต่อหน้า · ปุ่ม disabled ต้องบอกเหตุผล · row tools 3+ ยุบ `•••` · ตาราง scroll ในกรอบ · skeleton ตาม layout จริง · empty ≠ filtered-empty · สำเร็จ = toast, ล้มเหลว = toast + Alert ค้าง · target ≥ 44px

**ข้อความบนจอไม่บอกที่มาของข้อมูล (DL64)**: สถานะ หัวข้อ คำอธิบาย เหตุผล และข้อความแจ้งเตือน ไม่เขียน "จาก Booking" / "โดย Booking" / "ใน Booking" / "Smart Booking" — เช่น สถานะ "ยกเลิก" (ไม่ใช่ "ยกเลิกโดย Booking"), panel "ข้อมูลงาน", แถบ "ได้รับข้อมูลใบงานล่าสุดเมื่อ …", คอลัมน์ "ทีม" · คงไว้เฉพาะชื่อช่องที่เป็นเลขอ้างอิงที่ผู้ใช้ต้องใช้ค้นหรือเทียบ: "เลข Booking", "รหัสอ้างอิง Booking" และคำว่า Booking ในช่องค้นหา "เลขใบงาน / Booking / DO / SH" · ชื่อใน code / blueprint (`BookingStaleBanner`, Booking Reference panel) ไม่ต้องเปลี่ยน

---

## 6.6 State & Data Fetching

- Query keys แบบ root ตาม feature: `['work-orders', 'list', filters]`, `['recordings', deviceId, from, to]` (หน้า วิดีโอย้อนหลัง — DL59), `['work-orders', 'detail', id]`, `['devices', 'list', filters]`, `['evidence-exports', id]`, `['users', 'entra-directory']`
- Mutation ที่ต้องใช้ `If-Match` อ่าน `rowVersion` จาก cache ของ detail · 412 ⇒ toast "ข้อมูลถูกแก้โดยผู้อื่น" + refetch
- `availableActions` จาก server เป็นตัวกำหนดปุ่ม (ไม่คำนวณกติกาซ้ำที่ client)
- `usePermission(code | code[])` + `<Can permission>` แทน `permissions.includes()` กระจาย (refactor จาก reference)
- `Paged<T>` ย้ายไป `lib/paged.ts`

## 6.7 Realtime ฝั่ง client

- `RealtimeProvider` เดียว (port) · event ใหม่ `session:opened/closed`, `workorder:changed`, `integration:status` · ไม่เปิด socket เมื่อผู้ใช้เป็น `TEAM_LEADER` · `session:revoked` ที่ `scope: 'device'` (เครื่องของแอปมือถือ) ไม่ทำให้เว็บ logout — logout เฉพาะ scope `account` (DL105) · server ตัด socket เพราะสิทธิ์เปลี่ยน ⇒ รอสุ่มไม่เกิน 5 วินาที ขอ session ใหม่ แล้วต่อกลับด้วยสิทธิ์ปัจจุบัน (DL132)
- ออกจากระบบ ⇒ `useLogout` สั่งหยุดภาพที่เปิดอยู่ทุกช่องด้วย token เดิมก่อนล้าง (`streamStops.ts`) โควตาดูสดจึงว่างทันที · refresh มี timeout และลองซ้ำเมื่อชนกับแท็บอื่น (`REFRESH_RACE`) · ออกจากระบบแล้วไม่ refresh อีก (DL132)
- แผนที่: queue `gps:batch` flush ทุก 1s (pattern `liveMerge.ts`) · REST snapshot เมื่อ reconnect · poll 60s เฉพาะตอน socket หลุด · ประวัติเส้นทางไม่ refetch เอง (ทุกคำขอถูก audit)
- **ไม่มี `device:status`** (DL35) — ไม่ subscribe สถานะ online/offline · ภาพสดหลายจอ / คอลัมน์กล้องในหน้า ใบงาน / แผนที่ติดตาม / ก่อนเปิด live ดึงสถานะจาก API ตอนเปิดหน้า (`GET /devices`, `GET /work-orders`, `GET /tracking/positions` — api ถาม DSS device list ผ่าน cache Redis 10s, DL45, DL69) · แสดงเวลาอัปเดตจาก `platformStatusFetchedAt`
- รายการใบงาน: event ⇒ `invalidateQueries` (debounce 800ms) — ไม่ patch cache เอง ลดความเสี่ยงข้อมูลเพี้ยน
- `integration:status` (`{ source, isStale, lastReceivedAt }` — DL46) ⇒ `BookingStaleBanner` ทุกหน้าที่แสดงข้อมูล Booking · แสดงเมื่อ `isStale` (inbox backlog เกิน `booking.stale-after-minutes`) พร้อม "ได้รับข้อมูลจาก Smart Booking ล่าสุดเมื่อ {`lastReceivedAt`}"

## 6.8 i18n

- key แบบ namespace ต่อ feature (`workOrders.status.open`) · ข้อความไทยเป็นภาษาหลัก · ข้อความ error จาก backend แสดงตามที่ส่งมา (ภาษาไทย)
- ลบ key vehicle/dashcam ทั้งหมด (~110 ต่อภาษาใน reference)

## 6.9 Testing

- Unit: pure logic ทุกไฟล์ (`workOrderActions.ts`, `evidenceCameras.ts`, `evidenceRange.ts` รวม `inWorkWindow` — ทับบางส่วน / ขอบพอดี / `to = null` / ไม่มี `workWindow`, status mapping, filters) · component test ด้วย Testing Library (pattern เดิม, `src/test/setup.ts` บล็อก XHR จริง)
- Design guard tests ของ reference (`design-foundation.test.ts`, `design-system-source-rules.test.ts`) — port มาด้วยเพื่อกันการหลุด design rules
- E2E (Playwright) ชุดเล็กเฉพาะ flow หลัก: login → map → (`booking-simulator` POST check-in) → หน้า ใบงาน แสดงใบงาน + กล้อง (ปุ่ม ดูสด เมื่อออนไลน์) → รายละเอียดใบงานแสดง session ที่ระบบผูก + เลข DO / SH → ดูย้อนหลังจากใบงาน: เลือกกล้อง + ช่วงเวลาในช่วงใบงาน → playback / export → หน้า วิดีโอย้อนหลัง: เลือกกล้อง + วัน เห็นทั้งไฟล์ที่ผูกใบงานและไม่ผูก → (`booking-simulator` POST check-out) → ใบงานปิด · sidebar มี 11 เมนูสำหรับ `SUPER_ADMIN` และ 10 เมนูสำหรับ `ADMIN` (DL53) · login ด้วยบัญชี `TEAM_LEADER` ⇒ เห็นหน้า "ใช้งานผ่านแอปมือถือ" ทุก path (DL46, DL47 · component test `router.test.tsx`, `MobileOnlyPage.test.tsx`, `RealtimeProvider.test.tsx` ทำแล้ว — DL105)

---

## 6.10 Mobile app (หัวหน้าทีม)

- ผู้ใช้ = role `TEAM_LEADER` เท่านั้น (DL47) · ขอบเขตตาม requirement ฉบับ 2026-11-12 §4: **live กล้องของตัวเอง + รายละเอียดใบงานจาก Smart Booking** · เพิ่มสถานะเปิด / ปิด (`platformState` ใน `/mobile/me` และ `/mobile/jobs/:id` · ดึงใหม่เมื่อได้ `mobile:camera-status-changed` — DL108) และจุด GPS สดของกล้องตัวเอง (`gps:batch` ทาง `user:{id}`) — DL107 · ไม่มี playback, ประวัติเส้นทาง, talk, alert, user management — อยู่บน web (DL48)
- **codebase แยกจาก `client/`** ใช้ backend ชุดเดียวกับ web ผ่าน `/api/mobile/*`, `/api/streams/live` (+ stop / sessions), `/api/auth/*` (รวม `/auth/devices`), `/api/notifications*` (กล่องข้อความ + push tokens) (Part 5 §5.4) · backend ส่วนนี้ **ทำแล้ว (P5 · DL105)** · contract สำหรับทีม mobile + วิธีต่อ backend บนเครื่อง dev อยู่ที่ `docs/mobile/` (`mobile-api.md`, `local-testing.md`) · **ทีมเราพัฒนาเอง** (DL49) — stack และที่เก็บโค้ดทีมเลือกเอง · หน้าจอด้านล่างเป็นขอบเขตเริ่มต้น ทีมปรับ / เพิ่ม / ลดได้ (เพิ่มฟังก์ชันที่ต้องใช้ข้อมูลใหม่ = เพิ่ม endpoint `/api/mobile/*` + permission ของ `TEAM_LEADER`)
- ใช้คำและสีสถานะเดียวกับ web (Status → tone §6.5) · ข้อความไทยเป็นหลัก · target ≥ 44px · เล่น HLS บน iOS ต้องทดสอบเร็ว (Part 9 R9)

| หน้าจอ | เนื้อหา | API | Realtime / Push |
|---|---|---|---|
| Login | ปุ่ม Entra SSO (มีบัญชี Entra · app registration เดียวกับเว็บ) + ฟอร์ม username/password (ไม่มี Entra) — ทั้งสองแบบ (DL49) · ส่ง `device { installationId, platform, deviceName }` ทุกครั้ง (ลงทะเบียนเครื่องในคำขอเดียวกัน) แล้วลงทะเบียน FCM token · เก็บ refresh token ใน Keystore / Keychain ส่งทาง header `x-refresh-token` | `/auth/login`, `/auth/azure`, `/auth/refresh`, `/notifications/push-tokens` | `session:revoked` (scope `account` / `device`) ⇒ logout |
| **ผูกเครื่อง + ตั้ง PIN** (DL116) | หลัง login ได้ binding ticket ⇒ สร้าง key P-256 สองคู่ใน Keystore / Secure Enclave (key กู้ PIN ต้องปลดล็อกหน้าจอ) ⇒ ตั้ง PIN 6 หลัก (หรือใส่ PIN เดิมของบัญชี) ⇒ ผูกเครื่อง · ผูกครบ 2 เครื่อง ⇒ ให้เลือกเครื่องที่จะเอาออก | `/auth/device-binding` | — |
| **ใส่รหัส PIN** (DL116 แทน DL61) | เปิดแอปทุกครั้งใส่ PIN (หรือลายนิ้วมือ) · server ตรวจลายเซ็นของเครื่อง + PIN และนับครั้งผิด (5 ครั้งล็อกเครื่อง ⇒ login ใหม่) · token อยู่ในหน่วยความจำระหว่างแอปเปิดเท่านั้น · ลืม PIN ⇒ login ใหม่ หรือกู้ด้วย รหัสพนักงาน + เบอร์ + ปลดล็อกหน้าจอ · เปลี่ยน PIN ในหน้าตั้งค่า · แจ้งเตือน "ไม่ใช่คุณ กดยกเลิก" เมื่อ PIN เปิดแอปไม่ได้แล้ว ⇒ ปลดล็อกหน้าจอเพื่อยกเลิกเครื่องนั้น แล้วพาไปตั้ง PIN ใหม่ + เปลี่ยนรหัสผ่าน (DL118) | `/auth/pin/challenge`, `/auth/pin/login`, `/auth/pin/reset`, `/auth/pin/change`, `/auth/device-binding/revoke` | push `security-notice` |
| **เปิดใช้งานบัญชี / ลืมรหัสผ่าน** (DL116) | เปิดใช้งาน: รหัสพนักงาน + เบอร์ ⇒ รอผู้ดูแลอนุมัติ (poll สถานะ) ⇒ รับรหัส 4 หลักทาง push ⇒ ตั้งรหัสผ่าน + PIN · ลืมรหัสผ่าน: รหัสพนักงาน + เบอร์ + PIN ⇒ รหัส 4 หลักไปเครื่องที่ผูก ⇒ ตั้งรหัสผ่านใหม่ | `/auth/activation/*`, `/auth/password-reset/*` | push `auth-code` |
| **งานของฉัน** (หน้าแรก) | ชื่อทีม + ปุ่มลัด "กล้องของฉัน" · แท็บ **รอเริ่ม** (`Planned`) / **กำลังทำ** (`Open`) / **ล่าสุด** (`Closed` / `Cancelled` ≤ 7 วัน) · การ์ด: เลขใบงาน, ชื่องาน, DO / SH, เวลาแผน, สถานที่ · ไม่มีทีม / ไม่ได้เป็นหัวหน้า ⇒ empty state | `/mobile/me`, `/mobile/jobs?status=planned\|open\|recent` | `workorder:changed` (room `team:{id}`) ⇒ refetch |
| **รายละเอียดใบงาน** | เลขใบงาน, เลข Booking, DO, SH, สถานะ, เวลาแผน, check-in / check-out, สถานที่, กล้อง + ปุ่ม Live (ตาม `availableActions`), ช่วงเวลาที่กล้องเปิด (session เริ่ม/จบ — ว่างจนกว่าจะมี matching P3b) | `/mobile/jobs/:id` | `workorder:changed` · push "ใบงานใหม่ของทีม" เปิดหน้านี้ (`bodycam://jobs/{workOrderId}`) |
| **Live กล้องของฉัน** | full-screen player (HLS) · หยุดสตรีมเมื่อออกจากหน้า (`/streams/:token/stop`) · ภาพตัดเองภายใน ~15 วินาทีเมื่อกล้องพ้นความดูแลของทีม | `POST /streams/live`, `GET /streams/sessions` | — |
| กล้องของฉัน (ปุ่มลัด) | รายการกล้องของทีมจาก `/mobile/me` → Live | `/mobile/me` | — |
| กล่องข้อความ (API พร้อม — DL105) | รายการ "ใบงานใหม่ของทีม" และ "ความปลอดภัยของบัญชี" (DL116 · กดแล้วเปิดหน้า อุปกรณ์ของฉัน) 90 วัน · ตัวเลขยังไม่อ่าน · กดแล้วเปิดรายละเอียดใบงาน + ทำเครื่องหมายอ่าน | `/notifications`, `/notifications/unread-count`, `PATCH /notifications/:id/read`, `POST /notifications/read-all` | `notification:new` ⇒ อัปเดตตัวเลข |
| อุปกรณ์ของฉัน (API พร้อม — DL105) | เครื่องที่ login อยู่ / ผูกไว้ (`boundAt`, `pinLocked` — DL116) · เปลี่ยนชื่อ · ปิด / เปิดแจ้งเตือนต่อเครื่อง · เพิกถอนเครื่องที่หาย | `/auth/devices` | `session:revoked` scope `device` บนเครื่องที่ถูกเพิกถอน |

```mermaid
flowchart TB
  LOGIN["Login<br/>Entra SSO / username + password"] --> PINLOCK["ผูกเครื่อง + ใส่รหัส PIN<br/>server ตรวจ PIN + key ของเครื่อง"]
  PINLOCK --> HOME["งานของฉัน<br/>แท็บ รอเริ่ม · กำลังทำ · ล่าสุด"]
  HOME --> DETAIL["รายละเอียดใบงาน<br/>เลขใบงาน · DO · SH · เวลาแผน<br/>check-in / check-out · สถานที่ · กล้อง"]
  HOME --> MYCAM["กล้องของฉัน<br/>ปุ่มลัดหน้าแรก"]
  DETAIL --> LIVE["Live กล้องของฉัน<br/>full-screen player"]
  MYCAM --> LIVE
  PUSH["Push ใบงานใหม่ของทีม<br/>bodycam://jobs/{workOrderId}"] -.-> DETAIL
  HOME --> INBOX["กล่องข้อความ<br/>ใบงานใหม่ของทีม 90 วัน"]
  INBOX --> DETAIL
```
