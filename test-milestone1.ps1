# FILE: test-milestone1.ps1
#
# Milestone 1 test script — Authentication & Device Registration
#
# PREREQUISITES:
#   1. Server running:      npm start   (from C:\Users\<you>\kenya-pos-backend)
#   2. Migrations applied:  npm run migrate
#   3. Demo data seeded:    npm run seed
#      Copy the branch_id / user_id values the seed script prints and pass
#      them as parameters below (or edit the defaults directly).
#
# USAGE:
#   .\test-milestone1.ps1 `
#     -BranchId "<branch_id>" `
#     -OwnerId "<owner user_id>" `
#     -ManagerId "<manager user_id>" `
#     -CashierId "<cashier user_id>" `
#     -DeactivatedId "<deactivated user_id>"

param(
    [string]$BaseUrl = "http://localhost:3000",
    [Parameter(Mandatory=$true)][string]$BranchId,
    [Parameter(Mandatory=$true)][string]$OwnerId,
    [Parameter(Mandatory=$true)][string]$ManagerId,
    [Parameter(Mandatory=$true)][string]$CashierId,
    [Parameter(Mandatory=$true)][string]$DeactivatedId,
    [string]$OwnerPin = "1234",
    [string]$ManagerPin = "2345",
    [string]$CashierPin = "3456",
    [string]$DeactivatedPin = "9999"
)

$ErrorActionPreference = "Stop"
$script:PassCount = 0
$script:FailCount = 0

function Test-Result {
    param([string]$Name, [bool]$Condition, [string]$Detail = "")
    if ($Condition) {
        Write-Host "[PASS] $Name" -ForegroundColor Green
        $script:PassCount++
    } else {
        Write-Host "[FAIL] $Name  $Detail" -ForegroundColor Red
        $script:FailCount++
    }
}

# Wrapper: always returns a hashtable @{ StatusCode = <int>; Body = <parsed JSON or $null> }
function Invoke-Api {
    param(
        [string]$Method,
        [string]$Path,
        [hashtable]$Body = $null,
        [string]$Token = $null
    )
    $uri = "$BaseUrl$Path"
    $headers = @{ "Content-Type" = "application/json" }
    if ($Token) { $headers["Authorization"] = "Bearer $Token" }

    $jsonBody = $null
    if ($Body) { $jsonBody = $Body | ConvertTo-Json -Depth 10 }

    try {
        if ($jsonBody) {
            $response = Invoke-WebRequest -Uri $uri -Method $Method -Headers $headers -Body $jsonBody -UseBasicParsing
        } else {
            $response = Invoke-WebRequest -Uri $uri -Method $Method -Headers $headers -UseBasicParsing
        }
        $parsed = $null
        if ($response.Content) { $parsed = $response.Content | ConvertFrom-Json }
        return @{ StatusCode = [int]$response.StatusCode; Body = $parsed }
    }
    catch {
        $resp = $_.Exception.Response
        $statusCode = -1
        $errBody = $null
        if ($resp) {
            try { $statusCode = [int]$resp.StatusCode } catch { }
            if ($resp.PSObject.Methods.Name -contains 'GetResponseStream') {
                # Windows PowerShell 5.1 (System.Net.WebException)
                try {
                    $stream = $resp.GetResponseStream()
                    $reader = New-Object System.IO.StreamReader($stream)
                    $errBody = $reader.ReadToEnd() | ConvertFrom-Json
                } catch { }
            } elseif ($resp.Content) {
                # PowerShell 7+ (HttpResponseException / HttpResponseMessage)
                try {
                    $errBody = $resp.Content.ReadAsStringAsync().Result | ConvertFrom-Json
                } catch { }
            }
        }
        if ($statusCode -eq -1) {
            Write-Host "REQUEST ERROR on $Method $Path : $($_.Exception.Message)" -ForegroundColor Yellow
        }
        return @{ StatusCode = $statusCode; Body = $errBody }
    }
}

Write-Host "=== Milestone 1: Authentication & Device Registration ===" -ForegroundColor Cyan

# ---------------------------------------------------------------------------
# 1. Health check
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method GET -Path "/api/v1/health"
Test-Result "GET /health returns 200" ($r.StatusCode -eq 200)
Test-Result "GET /health reports status ok" ($r.Body.status -eq "ok")

# ---------------------------------------------------------------------------
# 2. Device registration
# ---------------------------------------------------------------------------
$deviceName = "Till-PS-Test-$(Get-Random)"
$r = Invoke-Api -Method POST -Path "/api/v1/auth/device/register" -Body @{
    branch_id   = $BranchId
    device_name = $deviceName
    platform    = "windows"
}
Test-Result "POST /auth/device/register succeeds (201)" ($r.StatusCode -eq 201)
$DeviceId = $r.Body.device_id
Test-Result "device/register returns a device_id" ($null -ne $DeviceId)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/device/register" -Body @{
    branch_id   = $BranchId
    device_name = $deviceName
    platform    = "windows"
}
Test-Result "Duplicate device/register returns 409" ($r.StatusCode -eq 409)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/device/register" -Body @{
    branch_id   = $BranchId
    device_name = "Till-PS-Test-Bad-Platform"
    platform    = "android"
}
Test-Result "device/register with invalid platform returns 400" ($r.StatusCode -eq 400)

# ---------------------------------------------------------------------------
# 3. Login — failure cases first (before any lockouts we intentionally cause)
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
    branch_id = $BranchId; user_id = $OwnerId; pin = "0000"; device_id = $DeviceId
}
Test-Result "Login with wrong PIN returns 401" ($r.StatusCode -eq 401)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
    branch_id = $BranchId; user_id = $DeactivatedId; pin = $DeactivatedPin; device_id = $DeviceId
}
Test-Result "Login as deactivated user returns 403" ($r.StatusCode -eq 403)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
    branch_id = $BranchId
}
Test-Result "Login with missing fields returns 400" ($r.StatusCode -eq 400)

# ---------------------------------------------------------------------------
# 4. Login — success (owner), then use $token everywhere below
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
    branch_id = $BranchId; user_id = $OwnerId; pin = $OwnerPin; device_id = $DeviceId
}
Test-Result "Login as owner succeeds (200)" ($r.StatusCode -eq 200)
$token = $r.Body.access_token
$refreshToken = $r.Body.refresh_token
Test-Result "Login response includes access_token" ($null -ne $token)
Test-Result "Login response includes refresh_token" ($null -ne $refreshToken)
Test-Result "Login response includes user.role = owner" ($r.Body.user.role -eq "owner")

# ---------------------------------------------------------------------------
# 5. /auth/me
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method GET -Path "/api/v1/auth/me" -Token $token
Test-Result "GET /auth/me with valid token succeeds (200)" ($r.StatusCode -eq 200)
Test-Result "/auth/me returns permissions array" ($r.Body.permissions.Count -gt 0)

$r = Invoke-Api -Method GET -Path "/api/v1/auth/me"
Test-Result "GET /auth/me without token returns 401" ($r.StatusCode -eq 401)

$r = Invoke-Api -Method GET -Path "/api/v1/auth/me" -Token "not-a-real-token"
Test-Result "GET /auth/me with garbage token returns 401" ($r.StatusCode -eq 401)

# ---------------------------------------------------------------------------
# 6. Refresh
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method POST -Path "/api/v1/auth/refresh" -Body @{ refresh_token = $refreshToken }
Test-Result "POST /auth/refresh succeeds (200)" ($r.StatusCode -eq 200)
Test-Result "/auth/refresh returns a new access_token" ($null -ne $r.Body.access_token)
$token = $r.Body.access_token   # rotate to the freshest access token

$r = Invoke-Api -Method POST -Path "/api/v1/auth/refresh" -Body @{ refresh_token = "garbage.token.value" }
Test-Result "POST /auth/refresh with invalid token returns 401" ($r.StatusCode -eq 401)

# ---------------------------------------------------------------------------
# 7. PIN change
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method POST -Path "/api/v1/auth/pin/change" -Token $token -Body @{
    current_pin = "0000"; new_pin = "5566"
}
Test-Result "pin/change with wrong current_pin returns 401" ($r.StatusCode -eq 401)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/pin/change" -Token $token -Body @{
    current_pin = $OwnerPin; new_pin = "1111"
}
Test-Result "pin/change with weak new_pin returns 400" ($r.StatusCode -eq 400)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/pin/change" -Token $token -Body @{
    current_pin = $OwnerPin; new_pin = "5566"
}
Test-Result "pin/change succeeds (200)" ($r.StatusCode -eq 200)
$OwnerPin = "5566"   # remember new PIN for the rest of the script

# ---------------------------------------------------------------------------
# 8. PIN reset (manager/owner only) + login with temporary PIN
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method POST -Path "/api/v1/auth/pin/reset" -Token $token -Body @{ user_id = $CashierId }
Test-Result "owner can pin/reset a cashier (200)" ($r.StatusCode -eq 200)
$tempPin = $r.Body.temporary_pin
Test-Result "pin/reset returns a temporary_pin" ($null -ne $tempPin)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
    branch_id = $BranchId; user_id = $CashierId; pin = $tempPin; device_id = $DeviceId
}
Test-Result "Cashier can log in with temporary PIN (200)" ($r.StatusCode -eq 200)
$cashierToken = $r.Body.access_token

$r = Invoke-Api -Method POST -Path "/api/v1/auth/pin/reset" -Token $cashierToken -Body @{ user_id = $CashierId }
Test-Result "cashier cannot pin/reset (403)" ($r.StatusCode -eq 403)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/pin/reset" -Token $token -Body @{ user_id = "00000000-0000-0000-0000-000000000000" }
Test-Result "pin/reset for nonexistent user returns 404" ($r.StatusCode -eq 404)

# ---------------------------------------------------------------------------
# 9. Account lockout after repeated failed logins (manager account, untouched so far)
# ---------------------------------------------------------------------------
for ($i = 1; $i -le 5; $i++) {
    $r = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
        branch_id = $BranchId; user_id = $ManagerId; pin = "0000"; device_id = $DeviceId
    }
}
Test-Result "5th consecutive failed login locks the account (423)" ($r.StatusCode -eq 423)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
    branch_id = $BranchId; user_id = $ManagerId; pin = $ManagerPin; device_id = $DeviceId
}
Test-Result "Correct PIN still rejected while locked (423)" ($r.StatusCode -eq 423)

# ---------------------------------------------------------------------------
# 10. Logout
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method POST -Path "/api/v1/auth/logout" -Body @{ refresh_token = $refreshToken }
Test-Result "POST /auth/logout succeeds (200)" ($r.StatusCode -eq 200)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/logout" -Body @{ refresh_token = $refreshToken }
Test-Result "Repeat logout with same token returns 404" ($r.StatusCode -eq 404)

$r = Invoke-Api -Method POST -Path "/api/v1/auth/refresh" -Body @{ refresh_token = $refreshToken }
Test-Result "refresh after logout returns 401" ($r.StatusCode -eq 401)

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
Write-Host ""
Write-Host "=== Results: $($script:PassCount) passed, $($script:FailCount) failed ===" -ForegroundColor Cyan
if ($script:FailCount -gt 0) { exit 1 } else { exit 0 }