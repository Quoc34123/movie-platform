param(
    [Parameter(Mandatory = $true)][string]$PublicUrl,
    [string]$EnvFile = (Join-Path $PSScriptRoot '../.env'),
    [switch]$Apply
)

$ErrorActionPreference = 'Stop'
if ($Apply -and [Environment]::GetEnvironmentVariable('MOVIE_PUBLIC_URL', 'Process')) {
    throw 'Remove the process MOVIE_PUBLIC_URL override before applying the .env configuration.'
}
$origin = $null
if ($PublicUrl -match '[\s\\]' -or -not [Uri]::TryCreate($PublicUrl, [UriKind]::Absolute, [ref]$origin) -or
    $origin.Scheme -notin @('http', 'https') -or -not $origin.Host -or $origin.UserInfo -or
    $origin.AbsolutePath -ne '/' -or $origin.Query -or $origin.Fragment) {
    throw 'PublicUrl must be an HTTP(S) origin, e.g. https://movies.example.com (no path, credentials, query or fragment).'
}
$path = (Resolve-Path -LiteralPath $EnvFile).Path
$url = $origin.GetLeftPart([UriPartial]::Authority)
$text = [IO.File]::ReadAllText($path)
$setting = "MOVIE_PUBLIC_URL=$url"
if ($text -match '(?m)^MOVIE_PUBLIC_URL=') {
    $text = [regex]::Replace($text, '(?m)^MOVIE_PUBLIC_URL=[^\r\n]*', $setting)
} else {
    $text = $text.TrimEnd() + [Environment]::NewLine + $setting + [Environment]::NewLine
}
[IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
Write-Output "Public origin set to $url. New checkout sessions and emails use this origin."
if ($Apply) {
    Push-Location (Join-Path $PSScriptRoot '..')
    try {
        # Existing volumes and dependencies are preserved. These services need new environments.
        # Windows PowerShell can turn normal Docker progress on stderr into errors.
        $ErrorActionPreference = 'Continue'
        & docker compose --env-file $path up -d --no-deps api-1 api-2 worker
        $ErrorActionPreference = 'Stop'
        if ($LASTEXITCODE -ne 0) { throw 'Compose could not apply the public origin.' }
    } finally { Pop-Location }
} else {
    Write-Output 'Recreate the API and worker with your deployment Compose files to apply it, or use -Apply for the base Compose stack.'
}
