# คู่มือกล้อง MPT230 ในแอปหัวหน้าทีม

เอกสารนี้ให้ทีม mobile ใช้เพิ่มเมนู "คู่มือกล้อง" ในแอปของหัวหน้าทีม กดแล้วเปิดหน้าคู่มือกล้อง MPT230 เต็มจอใน WebView โดยผู้ใช้ไม่ต้อง login ซ้ำ หน้าคู่มือทำเสร็จแล้วและอยู่บน server ของระบบ ทีม mobile จึงไม่ต้องทำเนื้อหา

## 1. งานที่ต้องทำ

- [ ] เพิ่มเมนู "คู่มือกล้อง"
- [ ] กดเมนูแล้วขอ ticket ใหม่ทุกครั้ง และเปิด `url` ที่ได้ใน WebView ทันที (ข้อ 3)
- [ ] ตั้งค่า WebView ให้รัน JavaScript รับ cookie และเล่นคลิปในหน้าได้ (ข้อ 4)
- [ ] คุมการนำทางและ error ของ WebView และมีหน้าข้อผิดพลาดพร้อมปุ่มลองใหม่ (ข้อ 5)
- [ ] ล้าง cookie ของ WebView เมื่อ logout หรือเปลี่ยนบัญชี (ข้อ 7)
- [ ] ตรวจว่า `url` ไม่อยู่ใน log ของแอป, log ของ HTTP client และ crash report
- [ ] ทดสอบ G01–G11 ก่อนส่งมอบ (ข้อ 9)

ไม่ต้องขอสิทธิ์เพิ่ม หัวหน้าทีมที่ผูกเครื่องและเข้าแอปแล้วใช้ access token เดิมได้เลย

## 2. ทำงานอย่างไร

1. ผู้ใช้กดเมนู "คู่มือกล้อง"
2. แอปเรียก `POST /mobile/camera-guide/ticket` ด้วย access token แล้วได้ `url` ที่ใช้ได้ 60 วินาที
3. แอปต่อ `url` กับ host แล้วเปิดใน WebView
4. server ตอบ 302 พร้อม cookie แล้วพา WebView ไปที่ `/nwl-mpt230/` ซึ่งเป็นหน้าคู่มือ ระหว่างนี้แอปแสดงสถานะกำลังโหลด

ต้องใช้ ticket เพราะแอปส่ง access token ทาง header แต่ WebView แนบ header นั้นไปกับภาพ คลิป และโมเดลในหน้าไม่ได้ ไฟล์พวกนี้จึงใช้ cookie แทน

cookie ใช้ได้กับไฟล์ใต้ `/nwl-mpt230/` เท่านั้น ค่าเริ่มต้นของอายุคือ 8 ชั่วโมง ผู้ใช้จึงอ่านต่อเนื่องได้โดยไม่ต้องขอ ticket ใหม่ แต่ server ตรวจบัญชี สิทธิ์ และเครื่องทุกครั้งที่ WebView ขอไฟล์ ถ้าบัญชีถูกระงับ เครื่องถูกเพิกถอน ผูกเครื่องใหม่ หรือ PIN ถูกล็อก คู่มือจะโหลดต่อไม่ได้ทันที

คู่มืออยู่ host เดียวกับ Base URL ของแอป ถ้า Base URL คือ `https://<host ของเว็บ>/api` คู่มืออยู่ที่ `https://<host ของเว็บ>/nwl-mpt230/` ส่วนเครื่อง dev ต้องต่อผ่าน nginx port 8080 ตาม [local-testing.md](local-testing.md) ข้อ 9 เพราะ API ที่ port 3000 ไม่มีไฟล์คู่มือ

## 3. ขอ ticket

```http
POST /api/mobile/camera-guide/ticket
Authorization: Bearer <access token ของแอป>
```

ไม่ต้องส่ง body server ตอบ 201:

```json
{
  "url": "/api/camera-guide/open?ticket=1FAX7CEj…",
  "expiresIn": 60
}
```

- `url` เป็น path ที่ขึ้นต้นด้วย `/api` อยู่แล้ว ให้ต่อกับ host ไม่ใช่กับ Base URL ที่ลงท้ายด้วย `/api` เช่น `https://<host ของเว็บ>` + `url` แบบเดียวกับ `playbackUrl` ของภาพสด
- `expiresIn` คืออายุของ `url` เป็นวินาที
- ใครมี `url` ก็เปิดคู่มือได้โดยไม่ต้องใส่ `Authorization` จึงห้ามเก็บไว้ใช้ซ้ำ ห้ามแชร์ และห้ามเขียนลง log
- ขอเมื่อผู้ใช้เปิดเมนูเท่านั้น ไม่ต้องขอล่วงหน้า เพราะ server บันทึกประวัติการเปิดคู่มือทุกครั้งที่ขอ

ถ้าขอ ticket ไม่สำเร็จ:

| HTTP | code | แอปทำอะไร |
|---|---|---|
| 401 | `UNAUTHORIZED` | access token หมดอายุ ให้ refresh แล้วขอใหม่ |
| 401 | `DEVICE_REVOKED`, `DEVICE_SESSION_REVOKED`, `SSO_SESSION_REVOKED` | เครื่องหรือ session ใช้ไม่ได้แล้ว ทำตาม [mobile-api.md](mobile-api.md) หัวข้อ 3.3 |
| 423 | `DEVICE_PIN_LOCKED` | เครื่องถูกล็อกเพราะใส่ PIN ผิดครบ 5 ครั้ง ทำตาม [mobile-api.md](mobile-api.md) หัวข้อ 3.3 |
| 403 | `FORBIDDEN` | token ไม่ได้มาจากเครื่องที่ผูกไว้ หรือบัญชีไม่มีสิทธิ์ดูข้อมูลกล้อง ให้แสดง `message` |
| 5xx, offline หรือหมดเวลา | ไม่มีหรือเป็น code อื่น | แสดงข้อผิดพลาดพร้อมปุ่มลองใหม่ |

## 4. ตั้งค่า WebView

| เรื่อง | Flutter (`webview_flutter` 4) | Android `WebView` | iOS `WKWebView` |
|---|---|---|---|
| JavaScript | `setJavaScriptMode(JavaScriptMode.unrestricted)` | `settings.javaScriptEnabled = true` | เปิดอยู่แล้ว |
| cookie | รับอยู่แล้ว | `CookieManager.getInstance().setAcceptCookie(true)` | รับอยู่แล้ว |
| คลิปสั้นในหน้า (ไม่มีเสียง) | บน Android ใช้ `setMediaPlaybackRequiresUserGesture(false)` ส่วนบน iOS ใช้ `allowsInlineMediaPlayback: true` กับ `mediaTypesRequiringUserAction: {}` | `settings.mediaPlaybackRequiresUserGesture = false` | `allowsInlineMediaPlayback = true` และ `mediaTypesRequiringUserActionForPlayback = []` |

- ถ้าไม่ตั้งค่าคลิป iPhone จะเปิดคลิปในเครื่องเล่นเต็มจอ
- iPhone ไม่มีปุ่มย้อนกลับของเครื่อง หน้านี้จึงต้องมีแถบหัวหรือปุ่มปิดของแอป
- ปุ่มย้อนกลับต้องปิดหน้าคู่มือทันที อย่าย้อนตามประวัติของ WebView เพราะทุกหัวข้อที่ผู้ใช้กดในคู่มือถูกเก็บเป็นประวัติ และหน้าคู่มือไม่มีลิงก์กลับเข้าแอป

## 5. การนำทางและ error ใน WebView

| WebView กำลังไปที่หรือได้รับ | แอปทำอะไร |
|---|---|
| `/api/camera-guide/open` หรือ path ใต้ `/nwl-mpt230/` บน host ของระบบ | ให้โหลดต่อ |
| path อื่นบน host ของระบบ เช่น `/camera-guide` หรือ `/login` | หยุดการนำทางแล้วขอ ticket ใหม่ WebView มาถึงตรงนี้เมื่อ cookie ใช้ไม่ได้ |
| หน้าหลักตอบ 401 (`CAMERA_GUIDE_TICKET_INVALID`) | ticket หมดอายุหรือไม่ถูกต้อง ให้หยุดแล้วขอ ticket ใหม่ |
| หน้าหลักตอบ error อื่น (404 หรือ 5xx) หรือโหลดไม่สำเร็จ เช่น offline หรือหมดเวลา | ซ่อน WebView แล้วแสดงข้อผิดพลาดของแอปพร้อมปุ่มลองใหม่ |
| ภาพหรือคลิปในหน้าตอบ error | ไม่ต้องทำอะไร |
| host อื่น เช่น เว็บผู้ผลิตหรือไฟล์ datasheet | หยุดการนำทางแล้วเปิดในเบราว์เซอร์ของเครื่อง |

- ขอ ticket ใหม่อัตโนมัติได้ 1 ครั้งต่อการเปิดเมนู ถ้ายังไม่สำเร็จ ให้แสดงข้อผิดพลาดพร้อมปุ่มลองใหม่ ปุ่มนี้เริ่มจากการขอ ticket ใหม่เสมอ
- ห้ามแสดงหน้า login ของเว็บในแอป
- ห้ามปล่อยหน้า error ของ WebView หรือของ server ค้างบนจอ หน้าของ Android แสดง URL ที่โหลดไม่สำเร็จ ซึ่งมี ticket อยู่ในนั้น ส่วนหน้าของ server เป็นข้อความอังกฤษและไม่มีปุ่มลองใหม่

จุดที่ต้องระวังของแต่ละแบบ:

- **Flutter**
  - Android เรียก `onHttpError` กับภาพและคลิปด้วยและไม่บอกว่าเป็นหน้าหลักหรือไม่ ให้เทียบ path เอง หน้าหลักมีแค่ `/api/camera-guide/open` กับ `/nwl-mpt230/`
  - iOS ไม่เรียก `onHttpError` กับภาพ แต่ `request` เป็น `null` ให้นับเป็นหน้าหลัก
  - หลังแอปตอบ `NavigationDecision.prevent` iOS เรียก `onWebResourceError` ด้วยรหัส 102 หรือ -999 ให้ข้าม
  - `onPageFinished` ถูกเรียกหลัง error ด้วย ให้แสดงคู่มือเฉพาะเมื่อยังอยู่ในสถานะกำลังโหลด
- **Android `WebView`** ตรวจ URL ใน `shouldOverrideUrlLoading` แล้วคืน `true` เพื่อหยุด ตรวจ HTTP status ตั้งแต่ 400 ขึ้นไปใน `onReceivedHttpError` และตรวจการโหลดไม่สำเร็จใน `onReceivedError` ทำเฉพาะเมื่อ `request.isForMainFrame` เป็น `true`
- **iOS `WKWebView`** ตรวจ URL ใน `decidePolicyFor navigationAction` ตรวจ HTTP status ตั้งแต่ 400 ขึ้นไปใน `decidePolicyFor navigationResponse` แล้วตอบ `.cancel` เพื่อหยุด และตรวจการโหลดไม่สำเร็จใน `didFailProvisionalNavigation` หลังแอปตอบ `.cancel` เอง iOS อาจเรียก callback นี้ด้วย ให้ข้ามครั้งนั้น ลิงก์ที่ขอเปิดหน้าต่างใหม่มี `targetFrame` เป็น `nil` ให้ส่งไปเบราว์เซอร์ของเครื่องเหมือนกัน

## 6. ตัวอย่าง Flutter

ใช้ package `webview_flutter`, `webview_flutter_android`, `webview_flutter_wkwebview` และ `url_launcher`

เปิดหน้าจากเมนู โดย `api` คือ HTTP client เดิมของแอปที่แนบ access token และ refresh ให้อยู่แล้ว:

```dart
Navigator.of(context).push(
  MaterialPageRoute(
    builder: (_) => CameraGuidePage(
      site: Uri.parse('https://<host ของเว็บ>'),
      requestTicketUrl: () async {
        final body = await api.post('/mobile/camera-guide/ticket');
        return body['url'] as String;
      },
    ),
  ),
);
```

ไฟล์ `camera_guide_page.dart`:

```dart
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import 'package:webview_flutter_wkwebview/webview_flutter_wkwebview.dart';

enum _GuideView { loading, ready, failed }

class CameraGuidePage extends StatefulWidget {
  const CameraGuidePage({
    super.key,
    required this.site,
    required this.requestTicketUrl,
  });

  final Uri site;
  final Future<String> Function() requestTicketUrl;

  @override
  State<CameraGuidePage> createState() => _CameraGuidePageState();
}

class _CameraGuidePageState extends State<CameraGuidePage> {
  static const _openPath = '/api/camera-guide/open';
  static const _guidePath = '/nwl-mpt230/';
  static const _stoppedByAppOnIos = {-999, 102};

  late final WebViewController _web = _createWebView();
  _GuideView _view = _GuideView.loading;
  bool _ticketRenewed = false;

  @override
  void initState() {
    super.initState();
    _open();
  }

  WebViewController _createWebView() {
    final params = WebViewPlatform.instance is WebKitWebViewPlatform
        ? WebKitWebViewControllerCreationParams(
            allowsInlineMediaPlayback: true,
            mediaTypesRequiringUserAction: const <PlaybackMediaTypes>{},
          )
        : const PlatformWebViewControllerCreationParams();
    final web = WebViewController.fromPlatformCreationParams(params)
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(
        NavigationDelegate(
          onNavigationRequest: _decide,
          onPageFinished: _onPageFinished,
          onHttpError: _onHttpError,
          onWebResourceError: _onLoadError,
        ),
      );
    final platform = web.platform;
    if (platform is AndroidWebViewController) {
      platform.setMediaPlaybackRequiresUserGesture(false);
    }
    return web;
  }

  Future<void> _open() async {
    setState(() => _view = _GuideView.loading);
    try {
      final url = await widget.requestTicketUrl();
      if (mounted) await _web.loadRequest(widget.site.resolve(url));
    } catch (_) {
      _fail();
    }
  }

  void _retry() {
    _ticketRenewed = false;
    _open();
  }

  void _renewTicket() {
    if (_ticketRenewed) return _fail();
    _ticketRenewed = true;
    _open();
  }

  void _fail() {
    if (mounted) setState(() => _view = _GuideView.failed);
  }

  NavigationDecision _decide(NavigationRequest request) {
    final uri = Uri.parse(request.url);
    final onSite =
        uri.scheme == widget.site.scheme &&
        uri.authority == widget.site.authority;
    if (!onSite) {
      if (uri.isScheme('https')) {
        launchUrl(uri, mode: LaunchMode.externalApplication);
      }
      return NavigationDecision.prevent;
    }
    if (uri.path == _openPath || uri.path.startsWith(_guidePath)) {
      return NavigationDecision.navigate;
    }
    _renewTicket();
    return NavigationDecision.prevent;
  }

  void _onPageFinished(String url) {
    final isGuide = Uri.parse(url).path.startsWith(_guidePath);
    if (_view == _GuideView.loading && isGuide && mounted) {
      setState(() => _view = _GuideView.ready);
    }
  }

  void _onHttpError(HttpResponseError error) {
    final path = error.request?.uri.path;
    final isPage = path == null || path == _openPath || path == _guidePath;
    if (!isPage) return;
    error.response?.statusCode == 401 ? _renewTicket() : _fail();
  }

  void _onLoadError(WebResourceError error) {
    final stoppedByApp = _stoppedByAppOnIos.contains(error.errorCode);
    if (error.isForMainFrame == true && !stoppedByApp) _fail();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('คู่มือกล้อง')),
      body: Stack(
        fit: StackFit.expand,
        children: [
          WebViewWidget(controller: _web),
          if (_view != _GuideView.ready)
            ColoredBox(
              color: Theme.of(context).scaffoldBackgroundColor,
              child: Center(
                child: _view == _GuideView.loading
                    ? const CircularProgressIndicator()
                    : Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Text('เปิดคู่มือกล้องไม่สำเร็จ'),
                          const SizedBox(height: 12),
                          FilledButton(
                            onPressed: _retry,
                            child: const Text('ลองใหม่'),
                          ),
                        ],
                      ),
              ),
            ),
        ],
      ),
    );
  }
}

Future<void> clearCameraGuideCookie() => WebViewCookieManager().clearCookies();
```

- เรียก `clearCameraGuideCookie()` ตอน logout และตอนเปลี่ยนบัญชี
- ตัวอย่างแสดงข้อความเดียวกันทุกกรณี ถ้าขอ ticket ได้ 403 ให้เปลี่ยนเป็น `message` จาก server
- WebView อยู่ใต้หน้ากำลังโหลดและหน้าข้อผิดพลาดตลอด ไม่ได้ถูกถอดออก เพื่อให้คู่มือรู้ขนาดจอจริงตั้งแต่เริ่ม
- โค้ดนี้ผ่าน `flutter analyze` และเทสต์กับ WebView จำลองบน Flutter 3.35.4 กับ `webview_flutter` 4.13.1 แล้ว แต่ยังไม่ได้รันบนมือถือจริง

## 7. ล้าง cookie เมื่อ logout หรือเปลี่ยนบัญชี

logout ของแอปไม่ถอดเครื่องออกจากบัญชี cookie ที่ค้างใน WebView จึงยังเปิดคู่มือได้จนหมดอายุ server ล้างแทนไม่ได้ แอปต้องล้างเอง

- Flutter: `WebViewCookieManager().clearCookies()` ต้องเรียกทั้งบน Android และ iOS เพราะ cookie ถูกเก็บถาวรทั้งสองระบบ
- Android: `CookieManager.getInstance().removeAllCookies(null)` แล้วตามด้วย `flush()`
- iOS: ใช้ `WKWebsiteDataStore.nonPersistent()` ใหม่ทุกครั้งที่เปิดเมนู cookie จะหายไปพร้อม WebView จึงแค่ปล่อย WebView ที่เปิดอยู่

ทั้ง Flutter และ Android ล้าง cookie ของ WebView ทุกหน้าในแอป ไม่ใช่เฉพาะคู่มือ

## 8. สิ่งที่ผู้ใช้เห็น

- จอที่เล็กกว่า 960 x 600 ซึ่งรวมโทรศัพท์ทุกเครื่อง แสดงคู่มือเป็นภาพนิ่งกับคลิปสั้น จอที่ใหญ่กว่านั้น เช่น แท็บเล็ตแนวนอน แสดงแบบ 3D ทั้งสองแบบมีเนื้อหาเดียวกัน
- เนื้อหาเป็นภาษาไทยและใช้พื้นหลังขาวเสมอ ไม่เปลี่ยนตามภาษาหรือธีมของแอป

## 9. ทดสอบก่อนส่งมอบ

- วิธีเปิดระบบทดสอบบนเครื่อง dev อยู่ใน [local-testing.md](local-testing.md) ข้อ 9 ส่วนอาการที่เจอบ่อยอยู่ในข้อ 10 ของไฟล์เดียวกัน
- รายการทดสอบ G01–G11 อยู่ใน [acceptance-test.md](acceptance-test.md) ข้อ 5 ต้องทดสอบบน Android และ iPhone จริง
- ใน [bruno](bruno) คือ request ที่ 6 (ขอ ticket) และ 7 (เปิด `url`)
