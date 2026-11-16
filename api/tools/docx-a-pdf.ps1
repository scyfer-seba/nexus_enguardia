# Convierte un .docx a PDF con Word (mismo formato exacto que la plantilla; texto seleccionable).
#   powershell -NoProfile -File tools/docx-a-pdf.ps1 <entrada.docx> <salida.pdf>
param([string]$Entrada, [string]$Salida)
$ErrorActionPreference = 'Stop'
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open((Resolve-Path $Entrada).Path, $false, $true)
  $doc.ExportAsFixedFormat($Salida, 17)   # 17 = wdExportFormatPDF
  $doc.Close(0)
} finally {
  $word.Quit()
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
}
