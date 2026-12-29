@echo off
chcp 65001 >nul
setlocal
title JAWAD VOICE STUDIO - Local Web Workstation

echo ==================================================
echo   JAWAD VOICE STUDIO - تشغيل محلي دون إنترنت
echo ==================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [خطأ] لم يتم العثور على Node.js على هذا الجهاز.
    echo يرجى تثبيت Node.js 22 LTS أو أحدث من: https://nodejs.org
    echo ثم أعد تشغيل هذا الملف.
    pause
    exit /b 1
)

where ffmpeg >nul 2>nul
if errorlevel 1 (
    echo [تنبيه] لم يتم العثور على FFmpeg في PATH.
    echo سيعمل التسجيل والمعالجة وتصدير WAV بشكل طبيعي،
    echo لكن تصدير MP3 وقياس LUFS الدقيق يتطلبان تثبيت FFmpeg.
    echo.
)

cd /d "%~dp0"

if not exist "node_modules" (
    echo [1/2] جارٍ تثبيت الاعتماديات المحلية لأول مرة فقط...
    call npm install
    if errorlevel 1 (
        echo [خطأ] فشل تثبيت الاعتماديات. تأكد من الاتصال بالإنترنت في المرة الأولى فقط.
        pause
        exit /b 1
    )
    echo.
)

echo [2/2] جارٍ تشغيل الخادم المحلي على http://localhost:3000 ...
echo لإنهاء البرنامج أغلق هذه النافذة أو اضغط Ctrl+C.
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
call npx tsx server.ts

if errorlevel 1 (
    echo.
    echo [خطأ] توقف الخادم المحلي بشكل غير متوقع.
    pause
    exit /b 1
)
