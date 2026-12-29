// Corps des fonctions PowerShell dédiées (`Get-Ologic*`, …). Source unique : le script JEA (ui/jeaScript.ts) les déclare sur
// l'hôte pour WinRM, et le transport SSH les définit à la volée (defineLine). Constantes : rien de variable n'y entre,
// les paramètres sont passés par le pipeline et bornés par le bloc `param` de la fonction.
// Importé par le navigateur : aucune dépendance Node hors du corps de defineLine.
/** Processus dont l'arrêt couperait l'hôte, la session de supervision ou la sécurité. Appliqué sur l'hôte et côté backend. */
export const PROTECTED_PROCESSES = [
  'System', 'Idle', 'Registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'svchost', 'fontdrvhost', 'dwm',
  'WmiPrvSE', 'wsmprovhost', 'sshd', 'MsMpEng', 'MemoryCompression', 'vmms', 'vmcompute',
];

export const FUNCTIONS = {
  'Get-OlogicWindowsUpdates': `
$session = New-Object -ComObject Microsoft.Update.Session
$searcher = $session.CreateUpdateSearcher()
$result = $searcher.Search("IsInstalled=0 and IsHidden=0")
$updates = foreach ($u in $result.Updates) {
    [PSCustomObject]@{
        Title          = $u.Title
        KBArticleIDs   = @($u.KBArticleIDs)
        MsrcSeverity   = if ($u.MsrcSeverity) { $u.MsrcSeverity } else { "Unspecified" }
        SizeMb         = [math]::Round($u.MaxDownloadSize / 1MB, 1)
        IsDownloaded   = $u.IsDownloaded
        RebootRequired = $u.RebootRequired
    }
}
@($updates) | ConvertTo-Json -Compress
`,
  'Install-OlogicWindowsUpdates': `
param([switch]$AutoReboot)
$session = New-Object -ComObject Microsoft.Update.Session
$searcher = $session.CreateUpdateSearcher()
$updatesToInstall = $searcher.Search("IsInstalled=0 and IsHidden=0").Updates
if ($updatesToInstall.Count -eq 0) {
    return (@{ installed = 0; resultCode = 2; rebootRequired = $false } | ConvertTo-Json -Compress)
}
$downloader = $session.CreateUpdateDownloader()
$downloader.Updates = $updatesToInstall
$downloader.Download() | Out-Null

$installer = $session.CreateUpdateInstaller()
$installer.Updates = $updatesToInstall
$installResult = $installer.Install()

if ($AutoReboot -and $installResult.RebootRequired) {
    Restart-Computer -Force
}
@{
    installed      = $updatesToInstall.Count
    resultCode     = $installResult.ResultCode
    rebootRequired = $installResult.RebootRequired
} | ConvertTo-Json -Compress
`,
  'Restart-OlogicComputer': `
& "$env:SystemRoot\\System32\\shutdown.exe" /r /f /t 15 /d p:0:0 /c 'OlogicOS'
if ($LASTEXITCODE -ne 0) { throw 'OlogicRebootFailed' }
@{ scheduled = $true; delaySec = 15 } | ConvertTo-Json -Compress
`,
  'Stop-OlogicComputer': `
& "$env:SystemRoot\\System32\\shutdown.exe" /s /f /t 15 /d p:0:0 /c 'OlogicOS'
if ($LASTEXITCODE -ne 0) { throw 'OlogicShutdownFailed' }
@{ scheduled = $true; delaySec = 15 } | ConvertTo-Json -Compress
`,
  // Cmdlets qualifiées par leur module : en session restreinte, des fonctions mandataires masquent Select-Object et consorts.
  // Toujours un objet en sortie : une requête en échec (-ErrorAction Stop) ne doit pas se lire « liste vide ».
  'Get-OlogicScheduledTasks': String.raw`
Import-Module ScheduledTasks -ErrorAction Stop
$all = @(Get-ScheduledTask -ErrorAction Stop | Where-Object { $_.TaskPath -notlike '\Microsoft\*' })
$items = foreach ($task in ($all | Microsoft.PowerShell.Utility\Select-Object -First 500)) {
    $info = $task | Get-ScheduledTaskInfo -ErrorAction SilentlyContinue
    [PSCustomObject]@{
        Path       = $task.TaskPath
        Name       = $task.TaskName
        State      = [string]$task.State
        LastRun    = if ($info.LastRunTime) { $info.LastRunTime.ToUniversalTime().ToString('o') } else { $null }
        NextRun    = if ($info.NextRunTime) { $info.NextRunTime.ToUniversalTime().ToString('o') } else { $null }
        LastResult = $info.LastTaskResult
    }
}
ConvertTo-Json -InputObject @{ items = @($items) } -Compress -Depth 3
`,
  'Invoke-OlogicScheduledTask': String.raw`
param(
    [Parameter(Mandatory)][ValidateSet('run', 'stop', 'enable', 'disable')][string]$Action,
    [Parameter(Mandatory)][ValidatePattern('^\\([^\\*?\[\]]+\\)*$')][string]$TaskPath,
    [Parameter(Mandatory)][ValidatePattern('^[^\\*?\[\]]+$')][string]$TaskName
)
if ($TaskPath -like '\Microsoft\*') { throw 'OlogicProtectedTask' }
Import-Module ScheduledTasks -ErrorAction Stop
$target = @{ TaskPath = $TaskPath; TaskName = $TaskName; ErrorAction = 'Stop' }
switch ($Action) {
    'run'     { Start-ScheduledTask @target }
    'stop'    { Stop-ScheduledTask @target }
    'enable'  { $null = Enable-ScheduledTask @target }
    'disable' { $null = Disable-ScheduledTask @target }
}
ConvertTo-Json -InputObject @{ state = [string](Get-ScheduledTask @target).State } -Compress
`,
  // Chaque contrôle est indépendant : un module absent donne null, jamais un échec de l'ensemble.
  // Le journal Security n'est pas exposé : seuls des totaux sortent de la fonction.
  'Get-OlogicSecurityPosture': String.raw`
$utc = { param($d) if ($d) { $d.ToUniversalTime().ToString('o') } else { $null } }
$defender = $null
try {
    $s = Get-MpComputerStatus -ErrorAction Stop
    $defender = @{ Enabled = [bool]$s.AntivirusEnabled; RealTime = [bool]$s.RealTimeProtectionEnabled; SignatureAgeDays = $s.AntivirusSignatureAge
        LastQuickScan = (& $utc $s.QuickScanEndTime); LastFullScan = (& $utc $s.FullScanEndTime) }
} catch { }
$firewall = $null
try { $firewall = @(Get-NetFirewallProfile -PolicyStore ActiveStore -ErrorAction Stop | ForEach-Object { @{ Name = [string]$_.Name; Enabled = ([string]$_.Enabled -eq 'True') } }) } catch { }
$bitlocker = $null
try { $bitlocker = @(Get-BitLockerVolume -ErrorAction Stop | ForEach-Object { @{ Mount = [string]$_.MountPoint; Type = [string]$_.VolumeType; Protection = [string]$_.ProtectionStatus } }) } catch { }
$admins = $null
try { $admins = @(Get-LocalGroupMember -SID 'S-1-5-32-544' -ErrorAction Stop | ForEach-Object { @{ Name = [string]$_.Name; Source = [string]$_.PrincipalSource; Class = [string]$_.ObjectClass } }) } catch { }
$logons = $null
try {
    $found = @()
    try { $found = @(Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4625; StartTime = (Get-Date).AddDays(-1) } -MaxEvents 1000 -ErrorAction Stop) }
    catch { if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { throw } }
    $top = { param($index) @($found | ForEach-Object { [string]$_.Properties[$index].Value } | Microsoft.PowerShell.Utility\Group-Object |
        Microsoft.PowerShell.Utility\Sort-Object Count -Descending | Microsoft.PowerShell.Utility\Select-Object -First 5 | ForEach-Object { @{ Name = $_.Name; Count = $_.Count } }) }
    $logons = @{ Total = $found.Count; Capped = ($found.Count -ge 1000); Accounts = (& $top 5); Addresses = (& $top 19) }
} catch { }
ConvertTo-Json -InputObject @{ Defender = $defender; Firewall = $firewall; BitLocker = $bitlocker; Admins = $admins; Logons = $logons } -Compress -Depth 4
`,
  'Get-OlogicProcesses': String.raw`
$cpu = @{}
try { Get-CimInstance -ClassName Win32_PerfFormattedData_PerfProc_Process -ErrorAction Stop | ForEach-Object { $cpu[[int]$_.IDProcess] = $_.PercentProcessorTime } } catch { }
$items = @(Get-Process -IncludeUserName -ErrorAction Stop | Where-Object { $_.Id -ne 0 } | ForEach-Object {
    @{ Id = $_.Id; Name = $_.ProcessName; User = $_.UserName; SessionId = $_.SessionId
       MemoryMb = [math]::Round($_.WorkingSet64 / 1MB); Cpu = [math]::Round($cpu[[int]$_.Id] / [Environment]::ProcessorCount, 1) }
})
ConvertTo-Json -InputObject @{ items = $items } -Compress -Depth 3
`,
  // Le nom est revérifié avec le PID : un PID réattribué entre l'affichage et l'arrêt ne tue pas un autre processus.
  'Stop-OlogicProcess': String.raw`
param(
    [Parameter(Mandatory)][ValidateRange(5, 2147483647)][int]$ProcessId,
    [Parameter(Mandatory)][ValidatePattern('^[^*?\[\]]{1,128}$')][string]$Name
)
$protected = ${PROTECTED_PROCESSES.map((p) => `'${p}'`).join(', ')}
$process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
$reason = $null
if (-not $process -or $process.ProcessName -ne $Name) { $reason = 'NOT_FOUND' }
elseif ($protected -contains $process.ProcessName) { $reason = 'PROTECTED_PROCESS' }
else { try { Stop-Process -Id $ProcessId -Force -ErrorAction Stop } catch { $reason = 'PROCESS_ACTION_FAILED' } }
ConvertTo-Json -InputObject @{ ok = ($null -eq $reason); reason = $reason } -Compress
`,
  // Sans quser (sortie traduite) : les sessions interactives sont celles qui portent un bureau ou un interpréteur.
  'Get-OlogicSessions': String.raw`
$all = @(Get-Process -IncludeUserName -ErrorAction Stop | Where-Object { $_.SessionId -gt 0 })
$items = @($all | Where-Object { @('explorer', 'sihost', 'taskhostw', 'rdpclip', 'cmd') -contains $_.ProcessName -and $_.UserName } |
    Microsoft.PowerShell.Utility\Group-Object SessionId | ForEach-Object {
        $id = [int]$_.Name
        $start = $_.Group | ForEach-Object { try { $_.StartTime } catch { } } | Microsoft.PowerShell.Utility\Sort-Object | Microsoft.PowerShell.Utility\Select-Object -First 1
        @{ Id = $id; User = $_.Group[0].UserName
           Remote = [bool]($all | Where-Object { $_.SessionId -eq $id -and $_.ProcessName -eq 'rdpclip' })
           Since = if ($start) { $start.ToUniversalTime().ToString('o') } else { $null }
           Processes = @($all | Where-Object { $_.SessionId -eq $id }).Count }
    })
ConvertTo-Json -InputObject @{ items = $items } -Compress -Depth 3
`,
  'Invoke-OlogicSessionAction': String.raw`
param(
    [Parameter(Mandatory)][ValidateSet('disconnect', 'logoff')][string]$Action,
    [Parameter(Mandatory)][ValidateRange(1, 65535)][int]$SessionId
)
$tool = if ($Action -eq 'logoff') { 'logoff.exe' } else { 'tsdiscon.exe' }
& "$env:SystemRoot\System32\$tool" $SessionId
ConvertTo-Json -InputObject @{ ok = ($LASTEXITCODE -eq 0) } -Compress
`,
  // Magasin de certificats lu par .NET : le fournisseur Cert: n'est pas visible dans la session JEA.
  'Get-OlogicHardwareHealth': String.raw`
$disks = $null
try {
    $disks = @(Get-PhysicalDisk -ErrorAction Stop | ForEach-Object {
        $r = $_ | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue
        @{ Id = [string]$_.DeviceId; Name = [string]$_.FriendlyName; Media = [string]$_.MediaType; Health = [string]$_.HealthStatus
           SizeGb = [math]::Round($_.Size / 1GB); Wear = $r.Wear; Temperature = $r.Temperature; ReadErrors = $r.ReadErrorsUncorrected; WriteErrors = $r.WriteErrorsUncorrected }
    })
} catch { }
$certs = $null
try {
    $store = [System.Security.Cryptography.X509Certificates.X509Store]::new('My', 'LocalMachine')
    $store.Open('ReadOnly')
    $certs = @($store.Certificates | ForEach-Object { @{ Thumbprint = $_.Thumbprint; Subject = $_.Subject; Issuer = $_.Issuer; NotAfter = $_.NotAfter.ToUniversalTime().ToString('o') } })
    $store.Close()
} catch { }
ConvertTo-Json -InputObject @{ Disks = $disks; Certificates = $certs } -Compress -Depth 3
`,
  // Rôle absent : `available: false`, et non une erreur. Les VM sont désignées par leur identifiant, jamais par leur nom.
  'Get-OlogicVMs': String.raw`
if (-not (Get-Module -ListAvailable -Name Hyper-V) -or -not (Get-Service -Name vmms -ErrorAction SilentlyContinue)) {
    return (ConvertTo-Json -InputObject @{ available = $false; items = @() } -Compress)
}
Import-Module Hyper-V -ErrorAction Stop
$items = @(Get-VM -ErrorAction Stop | ForEach-Object {
    @{ Id = [string]$_.Id; Name = $_.Name; State = [string]$_.State; CpuUsage = $_.CPUUsage; MemoryMb = [math]::Round($_.MemoryAssigned / 1MB)
       UptimeSec = [math]::Round($_.Uptime.TotalSeconds); Checkpoints = @(Get-VMSnapshot -VM $_ -ErrorAction SilentlyContinue).Count }
})
ConvertTo-Json -InputObject @{ available = $true; items = $items } -Compress -Depth 3
`,
  'Invoke-OlogicVMAction': String.raw`
param(
    [Parameter(Mandatory)][ValidateSet('start', 'shutdown', 'turnoff', 'checkpoint')][string]$Action,
    [Parameter(Mandatory)][ValidatePattern('^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$')][string]$VmId
)
Import-Module Hyper-V -ErrorAction Stop
$vm = Get-VM -Id $VmId -ErrorAction Stop
switch ($Action) {
    'start'      { Start-VM -VM $vm -ErrorAction Stop }
    'shutdown'   { Stop-VM -VM $vm -Force -ErrorAction Stop }
    'turnoff'    { Stop-VM -VM $vm -TurnOff -Force -ErrorAction Stop }
    'checkpoint' { Checkpoint-VM -VM $vm -SnapshotName ('OlogicOS ' + (Get-Date -Format 's')) -ErrorAction Stop }
}
ConvertTo-Json -InputObject @{ state = [string](Get-VM -Id $VmId -ErrorAction Stop).State } -Compress
`,
};


/** Une ligne (`powershell -Command -` lit stdin ligne à ligne) qui définit la fonction dans la session. Contenu constant. */
export const defineLine = (name) => `. ([scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(`function ${name} {${FUNCTIONS[name]}}`, 'utf8').toString('base64')}'))))`;
