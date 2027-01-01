#requires -Version 7.4
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('Prepare','Verify','Restore')][string]$Mode,
  [Parameter(Mandatory)][string]$Directory,
  [Parameter(Mandatory)][string]$LocalKeyFile,
  [switch]$CreateFirstKey
)
$ErrorActionPreference = 'Stop'
$box = Join-Path $Directory 'GamerPeru-SUPPORT_DATA_KEY_V1.json'
$utf8 = [Text.Encoding]::UTF8
$aad = $utf8.GetBytes('GamerPeru|production|SUPPORT_DATA_KEY_V1|v1')
$rounds = 600000
function Save-NewFile([string]$Path,[byte[]]$Bytes) {
  $part = "$Path.$([Guid]::NewGuid().ToString('N')).part"
  try {
    [IO.File]::WriteAllBytes($part, $Bytes)
    [IO.File]::Move($part,$Path,$false)
  } finally { if ([IO.File]::Exists($part)) { [IO.File]::Delete($part) } }
}
function Derive([byte[]]$Salt) {
  $secure = Read-Host 'Contraseña independiente de recuperación (entrada oculta)' -AsSecureString
  $ptr = [IntPtr]::Zero
  try {
    if ($secure.Length -lt 16) { throw 'Se requieren al menos 16 caracteres.' }
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToGlobalAllocUnicode($secure)
    $chars = [char[]]::new($secure.Length)
    [Runtime.InteropServices.Marshal]::Copy($ptr,$chars,0,$chars.Length)
    $bytes = $utf8.GetBytes($chars)
    return ,([Security.Cryptography.Rfc2898DeriveBytes]::Pbkdf2($bytes,$Salt,$rounds,[Security.Cryptography.HashAlgorithmName]::SHA256,32))
  } finally {
    if ($bytes) { [Array]::Clear($bytes) }
    if ($chars) { [Array]::Clear($chars) }
    if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeGlobalAllocUnicode($ptr) }
    $secure.Dispose()
  }
}
function Protect-Bytes([byte[]]$Key,[byte[]]$InputBytes,[byte[]]$Context) {
  $iv = [Security.Cryptography.RandomNumberGenerator]::GetBytes(12)
  $tag = [byte[]]::new(16); $cipher = [byte[]]::new($InputBytes.Length)
  $aes = [Security.Cryptography.AesGcm]::new($Key,16)
  try { $aes.Encrypt($iv,$InputBytes,$cipher,$tag,$Context) } finally { $aes.Dispose() }
  return [Convert]::ToBase64String([byte[]]($iv+$tag+$cipher))
}
function Open-Bytes([byte[]]$Key,[string]$Encoded,[byte[]]$Context) {
  $b = [Convert]::FromBase64String($Encoded)
  if ($b.Length -le 28) { throw 'Archivo incompleto.' }
  $plain = [byte[]]::new($b.Length-28)
  $aes = [Security.Cryptography.AesGcm]::new($Key,16)
  try { $aes.Decrypt([byte[]]$b[0..11],[byte[]]$b[28..($b.Length-1)],[byte[]]$b[12..27],$plain,$Context) } finally { $aes.Dispose() }
  return ,$plain
}
try {
  if ($Mode -eq 'Prepare') {
    if ([IO.File]::Exists($box)) { throw 'La copia ya existe. Utiliza Verify.' }
    if ([IO.File]::Exists($LocalKeyFile)) {
      $key = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($LocalKeyFile),$null,'CurrentUser')
    } else {
      if (!$CreateFirstKey) { throw 'No existe una clave local. Falta autorización para crearla.' }
      $key = [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
      Save-NewFile $LocalKeyFile ([Security.Cryptography.ProtectedData]::Protect($key,$null,'CurrentUser'))
    }
    if ($key.Length -ne 32) { throw 'Longitud de clave incorrecta.' }
    $salt = [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
    $derived = Derive $salt
    $fixture = $utf8.GetBytes("PRUEBA de recuperación $([Guid]::NewGuid())")
    $packet = [ordered]@{version=1;iterations=$rounds;salt=[Convert]::ToBase64String($salt);wrapped=(Protect-Bytes $derived $key $aad);fixture=(Protect-Bytes $key $fixture ([byte[]]::new(0)));fixtureHash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($fixture))}
    Save-NewFile $box ($utf8.GetBytes(($packet | ConvertTo-Json)))
  } else {
    # Offline restore: this path never opens the local DPAPI key.
    $packet = [IO.File]::ReadAllText($box) | ConvertFrom-Json
    if ($packet.version -ne 1 -or $packet.iterations -ne $rounds) { throw 'Formato desconocido.' }
    $derived = Derive ([Convert]::FromBase64String($packet.salt))
    $key = Open-Bytes $derived $packet.wrapped $aad
    $fixture = Open-Bytes $key $packet.fixture ([byte[]]::new(0))
    if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($fixture)) -cne $packet.fixtureHash) { throw 'El expediente sintético no coincide.' }
    if ($Mode -eq 'Restore') {
      Save-NewFile $LocalKeyFile ([Security.Cryptography.ProtectedData]::Protect($key,$null,'CurrentUser'))
    }
    Write-Output 'RESTORE_VERIFIED'
  }
} finally {
  foreach ($buffer in @($key,$derived,$fixture)) { if ($null -ne $buffer) { [Array]::Clear($buffer) } }
}
