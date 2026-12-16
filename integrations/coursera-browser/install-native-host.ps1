param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-p]{32}$')][string]$ExtensionId,
  [Parameter(Mandatory=$true)][string]$Executable,
  [ValidateSet('Chrome','Edge','Both')][string]$Browser = 'Both'
)
$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path -LiteralPath $Executable).Path
if (-not (Test-Path -LiteralPath $exe -PathType Leaf) -or [IO.Path]::GetExtension($exe) -ne '.exe') { throw 'Choose the built ME. executable.' }
$directory = Join-Path $env:LOCALAPPDATA 'app.me.desktop\coursera_companion'
New-Item -ItemType Directory -Path $directory -Force | Out-Null
$manifest = Join-Path $directory 'native-host.json'
@{ name='app.me.coursera_companion'; description='ME. local study activity companion'; path=$exe; type='stdio'; allowed_origins=@("chrome-extension://$ExtensionId/") } |
  ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifest -Encoding ASCII
$roots = @()
if ($Browser -in @('Chrome','Both')) { $roots += 'HKCU:\Software\Google\Chrome\NativeMessagingHosts' }
if ($Browser -in @('Edge','Both')) { $roots += 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts' }
foreach ($root in $roots) {
  $key = Join-Path $root 'app.me.coursera_companion'
  New-Item -Path $key -Force | Out-Null
  Set-Item -Path $key -Value $manifest
}
Write-Host 'Registered the native host for the specified extension. Open ME. and enable tracking in the extension popup.'
