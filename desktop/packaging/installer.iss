; Inno Setup 6 script for JAWAD VOICE STUDIO (Windows 11 x64)
; Non-admin per-user install supported (PrivilegesRequired=lowest)

[Setup]
AppName=JAWAD VOICE STUDIO
AppVersion=1.0.0
DefaultDirName={localappdata}\Programs\JawadVoiceStudio
DefaultGroupName=JAWAD VOICE STUDIO
PrivilegesRequired=lowest
OutputDir=output
OutputBaseFilename=JawadVoiceStudio-Setup-Win11-x64
Compression=lzma2
SolidCompression=yes
ArchitecturesInstallIn64BitMode=x64compatible

[Tasks]
Name: "desktopicon"; Description: "إنشاء اختصار على سطح المكتب"; Flags: unchecked

[Files]
Source: "..\dist\JawadVoiceStudio\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\JAWAD VOICE STUDIO"; Filename: "{app}\JawadVoiceStudio.exe"
Name: "{userdesktop}\JAWAD VOICE STUDIO"; Filename: "{app}\JawadVoiceStudio.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\JawadVoiceStudio.exe"; Description: "تشغيل JAWAD VOICE STUDIO"; Flags: nowait postinstall skipifsilent
