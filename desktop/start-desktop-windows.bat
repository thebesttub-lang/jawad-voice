@echo off
chcp 65001 >nul
setlocal
title JAWAD VOICE STUDIO - Windows 11 Native Desktop

echo ==================================================
echo   JAWAD VOICE STUDIO - النسخة الأصلية (PySide6)
echo ==================================================
echo.

cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
    echo [خطأ] لم يتم العثور على Python على هذا الجهاز.
    echo يرجى تثبيت Python 3.11 (x64) وتفعيل خيار Add Python to PATH.
    pause
    exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
    echo [1/3] جارٍ إنشاء بيئة Python محلية (.venv)...
    python -m venv .venv
    if errorlevel 1 (
        echo [خطأ] فشل إنشاء البيئة الافتراضية.
        pause
        exit /b 1
    )
)

".venv\Scripts\python.exe" -c "import PySide6, sounddevice, soundfile, numpy, scipy" >nul 2>nul
if errorlevel 1 (
    echo [2/3] جارٍ تثبيت مكتبات سطح المكتب لأول مرة...
    ".venv\Scripts\python.exe" -m pip install --upgrade pip
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
    if errorlevel 1 (
        echo [خطأ] فشل تثبيت المكتبات المطلوبة.
        pause
        exit /b 1
    )
)

echo [3/3] جارٍ تشغيل JAWAD VOICE STUDIO...
".venv\Scripts\python.exe" -m jawad_studio.main

if errorlevel 1 (
    echo.
    echo [خطأ] توقف التطبيق بشكل غير متوقع.
    pause
    exit /b 1
)
