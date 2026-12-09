# Route history popup cards — 2026-12-09

## Compact refinement requested after review

- Latest evidence: C:/Users/Werayut Jaisue/.codex/visualizations/2026/12/09/01a25a78-a13a-7841-ad44-1cb4e186ce0b/route-cards-check/compact-desktop.png.
- Deliberately reduced density after the user found the previous cards too large: observed width 261px; endpoint height 134px; stop height 180px. Content margin 10px 12px, heading gap 10px, row gap 6px.
- Latest typography supersedes the earlier values below: title 18px, time 15px, date/coordinates 13px; icons 16px, status dots 12px, corners 10px.
- Desktop 1280 × 720 and mobile 390 × 844 checked. Coordinates have equal clientWidth/scrollWidth (176px), with no horizontal clipping. Copy action displayed the success toast. No console errors or warnings.
- Final focused tests: 13 passed. Final typecheck/build and whitespace checks passed. No behavior or translation changes in this refinement.
- Result: passed. The remaining sections document the previous, larger design iteration.

final result: passed

- Source: C:/Users/WERAYU~1/AppData/Local/Temp/codex-clipboard-16873816-bfcb-45f0-a4ca-df80bafd8a5f.png (1404 × 794).
- Rendered evidence: C:/Users/Werayut Jaisue/.codex/visualizations/2026/12/09/01a25a78-a13a-7841-ad44-1cb4e186ce0b/route-cards-check/desktop.png (1280 × 720, desktop browser viewport).
- Scope: production RoutePointDetails rendered in real Leaflet popups in a temporary component preview. Authenticated route-history page was not exercised.
- Comparison: source and implementation opened together; compare individual popup regions rather than the presentation map. Source popups are about 427px wide; implementation popups about 318px wide. Source presentation is scaled about 0.745 for component comparison.
- Typography: existing Noto Sans Thai; title 22px, emphasized time 18px, date and coordinates 16px. Initial 20/16/14 sizing was enlarged after comparing with the reference; desktop.png records the result.
- Layout: rounded white popup, subtle border/shadow, status dot, clock/location rail, date beneath endpoint time, copy at right. Stop adds arrival/departure and duration. Actual maps and Leaflet markers are preserved rather than reproducing the illustration.
- Colors: existing success/warning/destructive tokens for start/stop/end; matching amber stop pin. Existing theme surfaces remain in use.
- Assets: existing Lucide Clock3/MapPin/Copy icons and Leaflet popup pointer. No new raster assets required.
- Copy: จุดเริ่ม / จุดแวะที่ 1 / จุดสิ้นสุด; เริ่มแวะ / สิ้นสุดแวะ / รวม 12 นาที. Numbered stops are deliberately retained as requested.
- Interactions: copy click showed success toast; close removed the popup; English toggle showed Start/Stop/End and Arrival/Departure; overnight fixture showed both dates and a 15-minute duration.
- Responsive: inspected 390 × 844 viewport with a 320px map area; no clipped popup content in the observed mobile state. A subsequent full-page mobile screenshot capture timed out, so there is no saved mobile screenshot.
- Console: no error/warning entries in final browser checks.
- Verification: frontend suite 178 files / 1,576 tests passed; final focused popup/copy tests 13 passed; final typecheck and production build passed; ESLint for touched TypeScript files and diff whitespace checks passed.
- Findings: no actionable P0/P1/P2 issues in the component preview. Full authenticated page integration and additional browser engines remain untested.

---

# ตรวจ layout แดชบอร์ด — 2 ธันวาคม 2026

final result: passed

## การตรวจล่าสุด: Animation และ skeleton ทุกหน้า

คำขอ: เวลาเลือกหน้าให้มี animation และหน้าโหลดใช้ skeleton พร้อมตรวจทุกหน้า

- เมนู, breadcrumb และลิงก์ภายในใช้ View Transition เฉพาะ main content: เข้า 180ms/ออก 100ms, ระยะเคลื่อนเข้า 4px; ไม่มีการรอ animation ก่อน render
- ใช้ skeleton แยกตามพื้นที่ dashboard, ตาราง/รายการ, แบบฟอร์ม, รายละเอียด และแผนที่/วิดีโอ รวม route hydration, session และการเตรียมหน้า login; controls เดิมยังอยู่ และ background refetch คงข้อมูลเดิม
- แก้ตำแหน่งใน Skeleton primitive ให้รองรับ absolute positioning จริง จึงเห็น loading บนแผนที่มือถือด้วย

| เส้นทาง/มุมมอง | ช่วงโหลด | เนื้อหาหลังโหลด + desktop/mobile |
|---|---|---|
| `/` | skeleton dashboard | ผ่าน |
| `/live-wall` | skeleton รายการกล้อง | ผ่าน |
| `/evidence` | skeleton player/รายการบันทึก | ผ่าน |
| `/tracking` | skeleton รายการและพื้นที่แผนที่ | ผ่าน |
| `/tracking?view=history` | skeleton ประวัติและแผนที่ | ผ่าน |
| `/tracking/history` | skeleton ประวัติและแผนที่ | ผ่าน |
| `/users` | skeleton ตาราง | ผ่าน |
| `/entra-users` | skeleton metrics/รายการ | ผ่าน |
| `/work-orders` | skeleton ตาราง | ผ่าน |
| `/work-orders/1` | skeleton รายละเอียด | ผ่าน |
| `/notifications` | skeleton รายการแจ้งเตือน | ผ่าน |
| `/audit-logs` | skeleton ตาราง | ผ่าน |
| `/settings` | skeleton แบบฟอร์ม | ผ่าน |
| `/login` | skeleton เตรียมหน้า | ผ่าน |
| `/missing-page` | หน้าคงที่ ไม่มีการดึงข้อมูล | ผ่าน |

- Browser: Chrome, 1440×960 และ 390×844 CSS px; API fixtures ถูกพักไว้จนตรวจ skeleton เสร็จ แล้วจึงปล่อยข้อมูล ตรวจครบ 15 เส้นทาง ไม่มี runtime errors หรือ page-level horizontal overflow
- Motion: คลิกครบ 11 เส้นทางใน sidebar และยืนยัน native animation จริง; ผ่าน keyboard Enter, เปลี่ยนหน้าระหว่าง animation และ mobile drawer
- Reduced motion: ไม่มี route animation; fallback เมื่อไม่มี `document.startViewTransition`: CSS entrance ทำงาน
- ผู้ตรวจ motion อิสระให้ `ship` สำหรับ dashboard → work orders หลังดู filmstrips และเฟรม 00/03/06 ทั้ง normal/reduced; ไม่มี material fixes ขอบเขตนี้ไม่ได้วัด frame pacing บนอุปกรณ์จริง
- Impeccable CLI ไม่สามารถ capture ชุดที่มี async animation เริ่มเพิ่มระหว่างทางได้ จึงใช้ Playwright หยุดและ sample native animations โดยตรงที่ 0/30/60/90/120/150/180ms พร้อมเก็บข้อจำกัดไว้ใน report
- Tests client: 117 files, 1059/1059 ผ่าน; typecheck, lint, build และ `git diff --check` ผ่าน คำเตือน bundle เกิน 500kB เดิมยังอยู่
- ตรวจซ้ำ: `npm run verify:loading` และ `npm run verify:motion` จาก `client/` โดยเปิด Vite ที่ `http://127.0.0.1:5173` ใช้ Chrome/Playwright ที่ติดตั้งไว้; ตั้ง `PLAYWRIGHT_MODULE_PATH`, `APP_URL`, `QA_OUTPUT` ได้
- ผลและภาพ: `%TEMP%/psd-page-loading/routes.json`, `motion.json`, `*-loading.png`, `*-ready.png`, `motion/{normal,reduced,fallback}/{report.json,filmstrip.png,frame-*.png}`
- ขอบเขต: ข้อมูลจำลองเฉพาะ browser; ไม่ได้ตรวจ SSO/backend จริง, stream จากกล้องจริง, tile server จริง หรือประสิทธิภาพบนอุปกรณ์จริง

ส่วนถัดไปเก็บหลักฐานการปรับ dashboard ในรอบก่อนหน้า

## การตรวจล่าสุด: แดชบอร์ดแสดงข้อมูลอย่างเดียว

ปรับตามคำขอเพิ่มเติมของผู้ใช้: ไม่มีปุ่มดูสด รีเฟรช ลองอีกครั้ง หรือลิงก์บนการ์ดกล้อง/ใบงาน ภายในเนื้อหา dashboard คำอธิบายใต้หัวข้อเปลี่ยนเป็น “แสดงภาพรวมสถานะกล้อง ใบงานวันนี้ และสถิติการใช้งานย้อนหลัง 7 วัน” พร้อมคำแปลอังกฤษ

- ตรวจ Chrome ด้วย network fixtures ที่มีสิทธิ์ `streaming:view-live`, `tracking:view`, `work-orders:read` ทั้งกรณีกล้องออนไลน์/ออฟไลน์และไม่มี session: ไม่พบปุ่ม ลิงก์ หรือ dialog ใน `<main>`
- ขนาด viewport: 1914 × 899, 1024 × 900, 390 × 844 CSS px, deviceScaleFactor 1; ไม่ล้นแนวนอน
- ทดสอบเวลาใน browser โดยเลื่อนไปสองรอบ 61 วินาที: ดึงข้อมูลใหม่อัตโนมัติและตัวเลขเปลี่ยน โดยไม่ต้องกดปุ่ม
- ตรวจภาพ desktop และ mobile แล้ว: คำอธิบายอ่านได้ การ์ดยังใช้กริดเดิม และมือถือเรียงเป็นคอลัมน์เดียว
- ไม่มี browser runtime/console error หรือ Vite overlay ในรอบนี้
- Tests dashboard + locale parity: 19/19 ผ่าน; รวมการกู้คืนจากโหลดผิดพลาดอัตโนมัติและการเปลี่ยนข้อมูลทุก 60 วินาที
- Tests client ทั้งหมด: 117 files, 1059/1059 ผ่าน; log มี error ที่จงใจสร้างใน `RouteErrorPage.test.tsx` และข้อความ reduced motion จากชุดทดสอบแผนที่ ไม่มี test failure
- Typecheck และ ESLint ของ dashboard/locales: ผ่าน
- Production build: ผ่าน พร้อมคำเตือนขนาด bundle เดิม
- Desktop: `C:/Users/WERAYU~1/AppData/Local/Temp/codex-dashboard-readonly-20261202/desktop.png` (1914 × 930 px; full page)
- Tablet: `C:/Users/WERAYU~1/AppData/Local/Temp/codex-dashboard-readonly-20261202/tablet.png`
- Mobile: `C:/Users/WERAYU~1/AppData/Local/Temp/codex-dashboard-readonly-20261202/mobile.png`
- Script: `%TEMP%/codex-dashboard-readonly-20261202.cjs`; ผลตรวจ: `%TEMP%/codex-dashboard-readonly-20261202/results.json`
- ผลการตรวจล่าสุด: passed; ไม่ได้ตรวจ SSO/backend/realtime จริง การอัปเดตจาก event มี unit tests เดิมครอบคลุมและผ่าน

รายละเอียดด้านล่างเป็นหลักฐานรอบปรับ layout ก่อนคำขอเอา action ออก

## ภาพอ้างอิงและขอบเขต

- Source: `C:/Users/WERAYU~1/AppData/Local/Temp/codex-clipboard-12a74951-4b0c-4e76-9aac-5e41022e66f3.png` (1659 × 800 px รวมขอบดำของภาพ)
- Implementation: `http://127.0.0.1:5173/` จาก Vite และคอมโพเนนต์จริงของแอป
- Desktop screenshot: `C:/Users/WERAYU~1/AppData/Local/Temp/codex-dashboard-layout-20261202/desktop.png` (1914 × 899 px)
- Tablet screenshot: `C:/Users/WERAYU~1/AppData/Local/Temp/codex-dashboard-layout-20261202/tablet.png` (1024 × 911 px; viewport 1024 × 900 CSS px)
- Mobile screenshot: `C:/Users/WERAYU~1/AppData/Local/Temp/codex-dashboard-layout-20261202/mobile.png` (390 × 1450 px; viewport 390 × 844 CSS px)
- Chrome headless, deviceScaleFactor 1, locale th-TH, timezone Asia/Bangkok
- ภาพอ้างอิงมีการย่อและขอบภาพ จึงเทียบสัดส่วนพื้นที่ของเนื้อหา โดยคง sidebar ฟอนต์ และ tokens ของแอปเดิม ไม่ใช้ขอบดำของภาพเป็นส่วนหนึ่งของ UI

## สถานะและหลักฐาน

ใช้ network fixtures แยกจากระบบจริง: กล้องทั้งหมด 1, ออนไลน์ 0, ออฟไลน์ 1, กำลังใช้งาน 0, ใบงานกำลังดำเนินการ 2 และกราฟ/รายการกล้องตามภาพอ้างอิง ไม่ได้เปลี่ยน API หรือข้อมูลจริง

เปิดภาพอ้างอิงและภาพ implementation ทั้งสามขนาดใน comparison input เดียวกัน ตรวจภาพรวม กราฟ ใบงาน และข้อความบนมือถือ โดยรายละเอียดในภาพเต็มอ่านได้ จึงไม่ต้องใช้ภาพ crop เพิ่ม

| จุดตรวจ | ผล |
|---|---|
| ลำดับและสัดส่วน | กราฟซ้าย : คอลัมน์ขวา = 3 : 2; กราฟเริ่ม y=286 และสิ้นสุด y=716 เสมอกับแผงด้านขวา |
| แผงด้านขวา | กำลังใช้งานอยู่บน ใบงานอยู่ล่าง ระยะห่าง 16px |
| รายการกล้อง | เต็มความกว้าง 1600px ด้านล่าง เริ่ม x เดียวกับกราฟ |
| ฟอนต์และ typography | ใช้คอมโพเนนต์ ฟอนต์ ขนาด และน้ำหนักเดิมของแอป; ข้อความไทยและตัวเลขอ่านได้ |
| สีและ tokens | ใช้พื้นหลัง สีเส้นขอบ สีกราฟ และสีสถานะเดิม |
| Assets และ icons | ใช้โลโก้และชุดไอคอนเดิม ไม่มี asset ใหม่หรือภาพแทน UI |
| Copy และข้อมูล | ใช้ i18n และข้อมูลจาก dashboard overview เดิม ไม่ฝังค่าจากภาพลง production |
| Responsive | 1024px ยังเป็นสองคอลัมน์; 390px เป็นคอลัมน์เดียว; ไม่ล้นแนวนอนทุกขนาดที่ตรวจ |
| กราฟ | แสดงครบ 7 แท่ง; สัดส่วนความสูง 2.1/7.3 ถูกต้อง; แท่งศูนย์ยังมองเห็น |
| รีเฟรช | คลิกแล้วมี request ใหม่และเวลาอัปเดตเปลี่ยนจาก 13:17:13 เป็น 13:18:13 |
| รายการกล้องหลายตัว | ทดสอบ 12 session; รายการสูงไม่เกิน 320px และเลื่อนภายในได้ |
| Browser health | URL/title ตรงหน้า dashboard, มีเนื้อหา, ไม่มี Vite error overlay, console error หรือ warning |

## ประวัติการตรวจ

รอบแรกหลังปรับกริด: ไม่พบ P0/P1/P2 ที่ต้องแก้เพิ่ม สี ฟอนต์ ข้อมูล และ interaction ใช้ระบบเดิม ความต่างของเวลาใน header และ email บัญชีทดสอบเป็นผลจากสถานะของ fixture

ตัวควบคุม Chrome ผ่าน CUA หมดเวลาระหว่างเปิด session เดิม จึงตรวจด้วย Playwright/Chrome ที่ติดตั้งอยู่แล้ว ใช้ profile ทดสอบแยกและ network fixtures ไม่ตรวจ SSO, backend หรือ realtime connection ในรอบภาพนี้

## การตรวจโค้ด

- `npm test -- src/features/dashboard/DashboardPage.test.tsx`: 18/18 ผ่าน
- `npm run typecheck`: ผ่าน
- ESLint เฉพาะสองไฟล์ที่แก้: ผ่าน
- `npm run build`: ผ่าน; มีคำเตือน bundle เกิน 500 kB ที่มีอยู่ในโปรเจกต์เดิม (ไม่ได้เปลี่ยน dependencies หรือการแบ่ง bundle)
- `git diff --check` เฉพาะสองไฟล์ที่แก้: ผ่าน
- Script และผลตรวจ browser: `%TEMP%/codex-dashboard-layout-20261202.cjs`, `%TEMP%/codex-dashboard-layout-20261202/results.json`

ไม่มีประเด็น P3 ที่จำเป็นต่อการส่งงาน ขอบเขตที่ยังไม่ตรวจคือข้อมูลจริงใน backend, SSO และ realtime ซึ่งไม่ได้แก้ในงานนี้
