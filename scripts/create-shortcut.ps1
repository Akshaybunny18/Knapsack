# Adds "Knapsack" shortcuts to the Desktop and the Start menu (Windows).
# Run from the Knapsack folder:  powershell -ExecutionPolicy Bypass -File scripts\create-shortcut.ps1
$root = Split-Path -Parent $PSScriptRoot
$sh = New-Object -ComObject WScript.Shell
$targets = @(
  [Environment]::GetFolderPath('Desktop'),
  (Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs')
)
foreach ($dir in $targets) {
  $lnk = $sh.CreateShortcut((Join-Path $dir 'Knapsack.lnk'))
  $lnk.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $lnk.Arguments = '"' + (Join-Path $root 'Knapsack.vbs') + '"'
  $lnk.WorkingDirectory = $root
  $lnk.IconLocation = (Join-Path $env:SystemRoot 'System32\imageres.dll') + ',3'
  $lnk.Description = 'Knapsack: your bags of todos, links, notes and files'
  $lnk.Save()
  Write-Host "Created $($lnk.FullName)"
}
