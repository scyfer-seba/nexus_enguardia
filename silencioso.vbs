' Ejecuta un .ps1 SIN ventana visible (ni un parpadeo de consola). Lo usan las
' tareas programadas ENGUARDIA-vigilante y ENGUARDIA-respaldo.
' Uso: wscript.exe silencioso.vbs "C:\ruta\script.ps1"
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & WScript.Arguments(0) & """", 0, True
