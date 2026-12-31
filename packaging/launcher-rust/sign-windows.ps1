param(
  [Parameter(Mandatory = $true)] [string] $PfxPath,
  [Parameter(Mandatory = $true)] [string] $Password,
  [Parameter(Mandatory = $true)] [string] $ExePath
)

$ErrorActionPreference = 'Stop'
if (!(Test-Path $PfxPath)) { throw "PFX not found: $PfxPath" }
if (!(Test-Path $ExePath)) { throw "EXE not found: $ExePath" }

$secure = ConvertTo-SecureString $Password -AsPlainText -Force
$cert = Import-PfxCertificate -FilePath $PfxPath -CertStoreLocation Cert:\CurrentUser\My -Password $secure
$signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Recurse -Filter signtool.exe |
  Where-Object { $_.FullName -match '\\x64\\' } |
  Sort-Object FullName -Descending |
  Select-Object -First 1
if (-not $signtool) { throw 'signtool.exe not found; install Windows 10/11 SDK' }

& $signtool.FullName sign /fd SHA256 /td SHA256 /tr 'http://timestamp.digicert.com' /sha1 $cert.Thumbprint $ExePath
$signature = Get-AuthenticodeSignature $ExePath
Write-Host "Signature status: $($signature.Status)"
if ($signature.Status -ne 'Valid') { throw "Signature verification failed: $($signature.StatusMessage)" }
