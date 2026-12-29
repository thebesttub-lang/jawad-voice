# JAWAD VOICE STUDIO — دليل البناء والتشغيل على Windows 11

> **تنبيه الشفافية:** لم تُبنَ حزمة `.exe` أو تُشغَّل واجهة `PySide6` داخل بيئة Linux السحابية الحالية (عدم توفر Windows أو أجهزة صوت أو حزم `pip`). نفّذ الخطوات التالية على جهاز **Windows 11 x64** حقيقي.

## الطريقة الأسرع (بنقرة واحدة)
- **لتشغيل محطة الويب الكاملة محلياً دون إنترنت:** انقر نقراً مزدوجاً على `start-windows.bat` في المجلد الرئيسي (يتطلب Node.js 22 ويفضّل وجود FFmpeg في `PATH`).
- **لتشغيل تطبيق Windows 11 الأصلي (PySide6):** انقر نقراً مزدوجاً على `desktop\start-desktop-windows.bat` (يتطلب Python 3.11 x64، وينشئ بيئة `.venv` ويثبّت المتطلبات تلقائياً في المرة الأولى).

## 1. المتطلبات (للبناء إلى EXE فقط — لا يحتاجها المستخدم النهائي)
- Python 3.11 (x64)
- Inno Setup 6 (لإنشاء ملف `Setup.exe`)
- نسخة `ffmpeg.exe` متوافقة مع LGPL في المسار `desktop/bin/ffmpeg.exe` (أو مثبتة في `PATH` للتشغيل المحلي)

## 2. تثبيت الاعتماديات وتجهيز النماذج المحلية Offline
```powershell
cd desktop
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
```
ضع أوزان نموذج `faster-whisper` (بصيغة CTranslate2 `int8`) داخل:
```
desktop/models/small/   (موصى به لأجهزة 4–8 GB RAM)
desktop/models/medium/  (لأجهزة 8 GB+ RAM)
```

## 3. التشغيل المباشر أو بناء ملف EXE والمثبّت
```powershell
python -m jawad_studio.main
```
أو لبناء `.exe` ومثبّت Windows:
```powershell
pyinstaller packaging\jawad_voice_studio.spec
"C:\Program Files (x86)\Inno Setup 6\ISCC.exe" packaging\installer.iss
```

## 4. قائمة اختبارات الجودة الإلزامية على Windows 11 نظيف
- [ ] فصل الإنترنت بالكامل قبل تشغيل البرنامج
- [ ] اكتشاف الميكروفون الافتراضي وفصله وإعادة توصيله أثناء التسجيل
- [ ] جلسة تسجيل 30 دقيقة + Pause / Resume + حفظ WAV
- [ ] معالجة الصوت (High-pass، تنقية الضوضاء، البوابة، AGC، الضاغط، De-esser) وتشغيل A/B/C
- [ ] تصدير WAV (16 / 24 / 32f) وMP3 (128 / 192 / 256 / 320 kbps) عبر FFmpeg
- [ ] اختبار إلغاء الصدى (AEC) بوجود مرجع WASAPI Loopback فعلي
- [ ] اختبار تفريغ العربية الفصحى والدارجة المغربية على 5+ عينات متنوعة وتوثيق نسبة الخطأ
- [ ] اختبار تشغيل التطبيق من حساب Windows عادي دون صلاحيات Administrator
