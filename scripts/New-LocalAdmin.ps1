param(
    [Parameter(Mandatory = $true)][string]$Email,
    [string]$JarPath = (Join-Path $PSScriptRoot '../backend/target/backend-0.0.1-SNAPSHOT.jar')
)

$ErrorActionPreference = 'Stop'
$Email = $Email.Trim()
if ($Email -match '[\s"\\]' -or $Email.Length -gt 254 -or -not $Email.Contains('@')) {
    throw 'Provide a valid ASCII email address.'
}
$jar = (Resolve-Path -LiteralPath $JarPath).Path
$java = (Get-Command java -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$originalPassword = [Environment]::GetEnvironmentVariable('MOVIE_ADMIN_PASSWORD', 'Process')
$securePassword = $null
$passwordPointer = [IntPtr]::Zero
$process = $null
try {
    $securePassword = Read-Host 'Administrator password (12 characters minimum, 72 UTF-8 bytes maximum)' -AsSecureString
    $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    [Environment]::SetEnvironmentVariable('MOVIE_ADMIN_PASSWORD',
        [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer), 'Process')
    # PowerShell handles the prompt; Java must use the environment rather than prompt a second time.
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo.FileName = $java
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.RedirectStandardInput = $true
    $process.StartInfo.RedirectStandardOutput = $true
    $process.StartInfo.RedirectStandardError = $true
    $process.StartInfo.Arguments = '-Dloader.main=com.movieplatform.identity.internal.IdentityAdminCommand -cp "' + $jar +
        '" org.springframework.boot.loader.launch.PropertiesLauncher "' + $Email + '"'
    if (-not $process.Start()) { throw 'Administrator command could not start.' }
    $process.StandardInput.Close()
    # Drain both streams concurrently so redirected callers receive output without pipe deadlocks.
    $outputTask = $process.StandardOutput.ReadToEndAsync()
    $errorTask = $process.StandardError.ReadToEndAsync()
    $process.WaitForExit()
    $commandExit = $process.ExitCode
    $outputText = $outputTask.GetAwaiter().GetResult()
    $errorText = $errorTask.GetAwaiter().GetResult()
    if ($outputText) { Write-Output $outputText.TrimEnd() }
    if ($errorText) { Write-Output $errorText.TrimEnd() }
} finally {
    [Environment]::SetEnvironmentVariable('MOVIE_ADMIN_PASSWORD', $originalPassword, 'Process')
    if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
    if ($null -ne $securePassword) { $securePassword.Dispose() }
    if ($null -ne $process) { $process.Dispose() }
}
exit $commandExit
