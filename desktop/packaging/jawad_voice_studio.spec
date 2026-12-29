# PyInstaller spec file for JAWAD VOICE STUDIO (Windows 11 x64)
# Run on Windows 11: pyinstaller packaging/jawad_voice_studio.spec
block_cipher = None

a = Analysis(
    ['../jawad_studio/main.py'],
    pathex=['..'],
    binaries=[
        # Place LGPL-compatible ffmpeg.exe in desktop/bin/ before building:
        # ('../bin/ffmpeg.exe', 'bin'),
    ],
    datas=[
        ('../THIRD_PARTY_LICENSES.md', '.'),
    ],
    hiddenimports=[
        'jawad_studio.ui.main_window',
        'jawad_studio.ui.theme',
        'jawad_studio.ui.waveform_widget',
        'jawad_studio.ui.workers',
        'jawad_studio.core.player_engine',
        'faster_whisper',
        'onnxruntime',
        'sounddevice',
        'soundfile',
        'numpy',
        'scipy.signal',
        'psutil',
    ],
    hookspath=[],
    runtime_hooks=[],
    excludes=['tkinter'],
    cipher=block_cipher,
)
pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='JawadVoiceStudio',
    debug=False,
    strip=False,
    upx=False,
    console=False,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    name='JawadVoiceStudio',
)
