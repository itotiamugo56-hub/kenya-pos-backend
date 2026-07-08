# FILE: test-milestone2.ps1
#
# Milestone 2 test script — User Management (Module B)
#
# PREREQUISITES:
#   1. Server running:      npm start
#   2. Migrations applied:  npm run migrate   (includes 002_users.sql)
#   3. Demo data seeded:    npm run seed
#      Pass the printed branch_id / owner / manager / cashier ids below.
#
# USAGE:
#   .\test-milestone2.ps1 `
#     -BranchId "<branch_id>" `
#     -OwnerId "<owner user_id>" `
#     -ManagerId "<manager user_id>" `
#     -CashierId "<cashier user_id>"

param(
    [string]$BaseUrl = "http://localhost:3000",
    [Parameter(Mandatory=$true)][string]$BranchId,
    [Parameter(Mandatory=$true)][string]$OwnerId,
    [Parameter(Mandatory=$true)][string]$ManagerId,
    [Parameter(Mandatory=$true)][string]$CashierId,
    [string]$OwnerPin = "1234",
    [string]$ManagerPin = "2345",
    [string]$CashierPin = "3456"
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

Write-Host "=== Milestone 2: User Management ===" -ForegroundColor Cyan

# ---------------------------------------------------------------------------
# 0. Log in as owner, manager, cashier to get tokens (built on Milestone 1)
# ---------------------------------------------------------------------------
$deviceResp = Invoke-Api -Method POST -Path "/api/v1/auth/device/register" -Body @{
    branch_id = $BranchId; device_name = "Till-M2-PS-$(Get-Random)"; platform = "windows"
}
$DeviceId = $deviceResp.Body.device_id
Test-Result "Setup: device registered" ($null -ne $DeviceId)

$ownerLogin = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
    branch_id = $BranchId; user_id = $OwnerId; pin = $OwnerPin; device_id = $DeviceId
}
$token = $ownerLogin.Body.access_token
Test-Result "Setup: owner login" ($null -ne $token)

$managerLogin = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
    branch_id = $BranchId; user_id = $ManagerId; pin = $ManagerPin; device_id = $DeviceId
}
$managerToken = $managerLogin.Body.access_token
Test-Result "Setup: manager login" ($null -ne $managerToken)

$cashierLogin = Invoke-Api -Method POST -Path "/api/v1/auth/login" -Body @{
    branch_id = $BranchId; user_id = $CashierId; pin = $CashierPin; device_id = $DeviceId
}
$cashierToken = $cashierLogin.Body.access_token
Test-Result "Setup: cashier login" ($null -ne $cashierToken)

# ---------------------------------------------------------------------------
# 1. List users
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method GET -Path "/api/v1/users?branch_id=$BranchId" -Token $token
Test-Result "GET /users as owner succeeds (200)" ($r.StatusCode -eq 200)
Test-Result "/users response has pagination fields" (($null -ne $r.Body.page) -and ($null -ne $r.Body.total))

$r = Invoke-Api -Method GET -Path "/api/v1/users?branch_id=00000000-0000-0000-0000-000000000000" -Token $managerToken
Test-Result "Manager querying a foreign branch_id returns 403" ($r.StatusCode -eq 403)

# ---------------------------------------------------------------------------
# 2. Create user — role-creation matrix
# ---------------------------------------------------------------------------
$suffix = Get-Random
$r = Invoke-Api -Method POST -Path "/api/v1/users" -Token $managerToken -Body @{
    branch_id = $BranchId; name = "PS Cashier $suffix"; role = "cashier"; pin = "8264"
}
Test-Result "Manager can create a cashier (201)" ($r.StatusCode -eq 201)
$newCashierId = $r.Body.id

$r = Invoke-Api -Method POST -Path "/api/v1/users" -Token $managerToken -Body @{
    branch_id = $BranchId; name = "PS Manager Attempt $suffix"; role = "manager"; pin = "7391"
}
Test-Result "Manager creating a manager returns 403 (role matrix)" ($r.StatusCode -eq 403)

$r = Invoke-Api -Method POST -Path "/api/v1/users" -Token $cashierToken -Body @{
    branch_id = $BranchId; name = "PS Rogue $suffix"; role = "cashier"; pin = "8264"
}
Test-Result "Cashier cannot create users (403)" ($r.StatusCode -eq 403)

$r = Invoke-Api -Method POST -Path "/api/v1/users" -Token $token -Body @{
    branch_id = $BranchId; name = "PS Manager $suffix"; role = "manager"; pin = "7391"
}
Test-Result "Owner can create a manager (201)" ($r.StatusCode -eq 201)
$newManagerId = $r.Body.id

$r = Invoke-Api -Method POST -Path "/api/v1/users" -Token $token -Body @{
    branch_id = $BranchId; name = "PS Manager $suffix"; role = "cashier"; pin = "8264"
}
Test-Result "Duplicate name in same branch returns 400" ($r.StatusCode -eq 400)

$r = Invoke-Api -Method POST -Path "/api/v1/users" -Token $token -Body @{
    branch_id = $BranchId; name = "PS Weak Pin $suffix"; role = "cashier"; pin = "1111"
}
Test-Result "Weak PIN on user create returns 400" ($r.StatusCode -eq 400)

# ---------------------------------------------------------------------------
# 3. Get / Patch / Delete with role hierarchy
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method GET -Path "/api/v1/users/$newCashierId" -Token $token
Test-Result "GET /users/:id succeeds (200)" ($r.StatusCode -eq 200)

$r = Invoke-Api -Method GET -Path "/api/v1/users/00000000-0000-0000-0000-000000000000" -Token $token
Test-Result "GET /users/:id for missing user returns 404" ($r.StatusCode -eq 404)

$r = Invoke-Api -Method PATCH -Path "/api/v1/users/$newManagerId" -Token $managerToken -Body @{ name = "Hacked" }
Test-Result "Manager patching a peer manager returns 403" ($r.StatusCode -eq 403)

$r = Invoke-Api -Method PATCH -Path "/api/v1/users/$newCashierId" -Token $managerToken -Body @{ name = "Renamed by Manager" }
Test-Result "Manager can patch a cashier they manage (200)" ($r.StatusCode -eq 200)

$r = Invoke-Api -Method PATCH -Path "/api/v1/users/$newCashierId" -Token $managerToken -Body @{ role = "manager" }
Test-Result "Manager promoting cashier to manager returns 403" ($r.StatusCode -eq 403)

$r = Invoke-Api -Method PATCH -Path "/api/v1/users/$newCashierId" -Token $token -Body @{}
Test-Result "PATCH with empty body returns 400" ($r.StatusCode -eq 400)

$r = Invoke-Api -Method DELETE -Path "/api/v1/users/$newCashierId" -Token $cashierToken
Test-Result "Cashier cannot deactivate users (403)" ($r.StatusCode -eq 403) "got $($r.StatusCode): $($r.Body | ConvertTo-Json -Compress)"

$r = Invoke-Api -Method DELETE -Path "/api/v1/users/$newCashierId" -Token $token
Test-Result "Owner deactivates a user (200, soft delete)" (($r.StatusCode -eq 200) -and ($r.Body.deactivated -eq $true)) "got $($r.StatusCode): $($r.Body | ConvertTo-Json -Compress)"

$r = Invoke-Api -Method GET -Path "/api/v1/users/$newCashierId" -Token $token
Test-Result "Deactivated user now shows active=false" ($r.Body.active -eq $false) "got $($r.StatusCode): $($r.Body | ConvertTo-Json -Compress)"

$r = Invoke-Api -Method DELETE -Path "/api/v1/users/00000000-0000-0000-0000-000000000000" -Token $token
Test-Result "DELETE on missing user returns 404" ($r.StatusCode -eq 404) "got $($r.StatusCode): $($r.Body | ConvertTo-Json -Compress)"

# ---------------------------------------------------------------------------
# 4. Audit log
# ---------------------------------------------------------------------------
$r = Invoke-Api -Method GET -Path "/api/v1/users/$ManagerId/audit-log" -Token $token
Test-Result "GET /users/:id/audit-log as owner succeeds (200)" ($r.StatusCode -eq 200)
Test-Result "audit-log contains at least one entry" ($r.Body.data.Count -gt 0)

$r = Invoke-Api -Method GET -Path "/api/v1/users/$ManagerId/audit-log" -Token $cashierToken
Test-Result "Cashier viewing audit-log returns 403" ($r.StatusCode -eq 403)

$r = Invoke-Api -Method GET -Path "/api/v1/users/$ManagerId/audit-log?from=not-a-date" -Token $token
Test-Result "audit-log with malformed 'from' returns 400" ($r.StatusCode -eq 400)

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
Write-Host ""
Write-Host "=== Results: $($script:PassCount) passed, $($script:FailCount) failed ===" -ForegroundColor Cyan
if ($script:FailCount -gt 0) { exit 1 } else { exit 0 }