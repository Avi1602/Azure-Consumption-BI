<#
.SYNOPSIS
    One-click setup for ICM Tracker Tool.

.DESCRIPTION
    Installs dependencies, initializes Edge browser profile, and optionally
    registers a Windows Task Scheduler task for daily execution.

.NOTES
    Run this script ONCE on any new machine to set up the automation.
#>

param(
    [switch]$SkipSchedule
)

$ErrorActionPreference = "Stop"
$toolDir = $PSScriptRoot

Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  ICM Tracker Tool - Setup" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# ─── Step 1: Check prerequisites ─────────────────────────────────────────────
Write-Host "[1/5] Checking prerequisites..." -ForegroundColor Yellow

# Node.js
$nodeVersion = node --version 2>$null
if (-not $nodeVersion) {
    Write-Host "  ERROR: Node.js is not installed." -ForegroundColor Red
    Write-Host "  Download from: https://nodejs.org/" -ForegroundColor Gray
    exit 1
}
Write-Host "  Node.js: $nodeVersion" -ForegroundColor Green

# Outlook
try {
    $outlook = New-Object -ComObject Outlook.Application
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($outlook) | Out-Null
    Write-Host "  Outlook: Available" -ForegroundColor Green
} catch {
    Write-Host "  WARNING: Outlook COM not available. Email sending may fail." -ForegroundColor Yellow
}

# Outlook Programmatic Access Security
$regPath = "HKCU:\Software\Microsoft\office\16.0\outlook\security"
try {
    if (-not (Test-Path $regPath)) {
        New-Item -Path $regPath -Force | Out-Null
    }
    Set-ItemProperty -Path $regPath -Name "PromptOOBSend" -Value 2 -Type DWord -Force
    Set-ItemProperty -Path $regPath -Name "AdminSecurityMode" -Value 3 -Type DWord -Force
    Write-Host "  Outlook security: Programmatic send allowed" -ForegroundColor Green
} catch {
    Write-Host "  WARNING: Could not set Outlook security registry." -ForegroundColor Yellow
}

# Edge browser
$edgePath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edgePath)) {
    $edgePath = "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
}
if (Test-Path $edgePath) {
    Write-Host "  Edge: Available" -ForegroundColor Green
} else {
    Write-Host "  WARNING: Microsoft Edge not found at default path." -ForegroundColor Yellow
}

# ─── Step 2: Install npm dependencies ────────────────────────────────────────
Write-Host ""
Write-Host "[2/5] Installing Playwright..." -ForegroundColor Yellow
Push-Location $toolDir
try {
    npm install --quiet 2>&1 | Out-Null
    Write-Host "  Playwright installed" -ForegroundColor Green
} catch {
    Write-Host "  ERROR: npm install failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
} finally {
    Pop-Location
}

# ─── Step 3: Create Edge browser profile for automation ──────────────────────
Write-Host ""
Write-Host "[3/5] Setting up Edge browser profile..." -ForegroundColor Yellow

$edgeProfile = "$env:USERPROFILE\EdgePlaywright"
if (-not (Test-Path $edgeProfile)) {
    New-Item -Path $edgeProfile -ItemType Directory -Force | Out-Null
    Write-Host "  Created profile at: $edgeProfile" -ForegroundColor Green
    Write-Host "  NOTE: On first run, Edge will open for sign-in." -ForegroundColor Cyan
} else {
    Write-Host "  Profile already exists: $edgeProfile" -ForegroundColor Green
}

# Create output and log dirs
@("$toolDir\output", "$toolDir\logs", "$toolDir\logs\daily") | ForEach-Object {
    if (-not (Test-Path $_)) { New-Item -Path $_ -ItemType Directory -Force | Out-Null }
}
Write-Host "  Created output/ and logs/ directories" -ForegroundColor Green

# ─── Step 4: Load and validate config ────────────────────────────────────────
Write-Host ""
Write-Host "[4/5] Configuration..." -ForegroundColor Yellow

$configPath = "$toolDir\config.json"
if (-not (Test-Path $configPath)) {
    $configPath = "$toolDir\config.example.json"
    Write-Host "  Using config.example.json — copy to config.json and customize." -ForegroundColor Yellow
}

$config = Get-Content $configPath -Raw | ConvertFrom-Json

if (-not $config.teams -or $config.teams.Count -eq 0) {
    Write-Host "  ERROR: No teams configured in config.json" -ForegroundColor Red
    exit 1
}

Write-Host "  Teams      : $($config.teams.name -join ', ')" -ForegroundColor White
Write-Host "  Morning    : Daily at $($config.schedule)" -ForegroundColor White
$aftTime = if ($config.scheduleAfternoon) { $config.scheduleAfternoon } else { "16:00" }
Write-Host "  Afternoon  : Daily at $aftTime" -ForegroundColor White

# ─── Step 5: Register scheduled task ─────────────────────────────────────────
Write-Host ""
Write-Host "[5/5] Scheduled task..." -ForegroundColor Yellow

if ($SkipSchedule) {
    Write-Host "  Skipped (-SkipSchedule)" -ForegroundColor Gray
} else {
    $orgName = if ($config.orgName) { $config.orgName } else { "ICM Tracker" }
    $taskName = "$orgName - ICM Daily Status"

    $action = New-ScheduledTaskAction `
        -Execute "node" `
        -Argument "fetch-icm-incidents.js" `
        -WorkingDirectory $toolDir

    $triggerMorning = New-ScheduledTaskTrigger -Daily -At $config.schedule
    $triggerAfternoon = New-ScheduledTaskTrigger -Daily -At $aftTime

    $settings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -StartWhenAvailable `
        -RunOnlyIfNetworkAvailable `
        -RestartCount 3 `
        -RestartInterval (New-TimeSpan -Minutes 5)

    $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($existing) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }

    try {
        Register-ScheduledTask `
            -TaskName $taskName `
            -Action $action `
            -Trigger @($triggerMorning, $triggerAfternoon) `
            -Settings $settings `
            -Description "Sends daily IcM status emails for $orgName." `
            -RunLevel Limited | Out-Null

        Write-Host "  Task registered: '$taskName'" -ForegroundColor Green
    } catch {
        Write-Host "  WARNING: Could not register task (may need Admin)." -ForegroundColor Yellow
    }
}

# ─── Done ─────────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "  Setup Complete!" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host ""
Write-Host "  Quick Start:" -ForegroundColor Yellow
Write-Host "    node fetch-icm-incidents.js" -ForegroundColor White
Write-Host ""
