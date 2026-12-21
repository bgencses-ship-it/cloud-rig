<#
.SYNOPSIS
    Bilgisayari hazirbekleme (Sleep / S3-Modern Standby) moduna alir (Hibernate degil).
#>
$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public class RigPowerNative {
    [DllImport("Powrprof.dll", SetLastError = true)]
    public static extern bool SetSuspendState(bool hibernate, bool forceCritical, bool disableWakeEvent);
}
"@

[void][RigPowerNative]::SetSuspendState($false, $false, $false)
