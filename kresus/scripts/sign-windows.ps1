param(
    [Parameter(Mandatory)]
    [string] $FilePath,
    [switch] $VerifyOnly
)

$ErrorActionPreference = 'Stop'

if (-not $VerifyOnly) {
    & $env:CERTUM_SIGNTOOL_PATH sign /sha1 $env:CERTUM_CERT_THUMBPRINT /fd SHA256 /tr http://time.certum.pl /td SHA256 $FilePath
    if ($LASTEXITCODE -ne 0) {
        throw "SignTool failed to sign $FilePath."
    }
}

$signature = Get-AuthenticodeSignature -LiteralPath $FilePath
if ($signature.Status -ne 'Valid' -or -not $signature.TimeStamperCertificate -or
    $signature.SignerCertificate.Thumbprint -ne $env:CERTUM_CERT_THUMBPRINT) {
    throw "Expected a valid, timestamped signature from the configured certificate on $FilePath."
}
