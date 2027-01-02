param([Parameter(Mandatory=$true)][string]$App)
$ErrorActionPreference='Stop'
$Data=Join-Path ([IO.Path]::GetTempPath()) ('u1-native-smoke-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $Data | Out-Null
$PortReservation=[System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback,0)
$PortReservation.Start();$Port=$PortReservation.LocalEndpoint.Port;$PortReservation.Stop()
$env:AETHER_DATA_DIR=$Data;$env:PORT=[string]$Port
$Proc=Start-Process -FilePath $App -PassThru
try {
 $Ready=$false
 for($i=0;$i -lt 90;$i++) {
   if($Proc.HasExited){throw 'Native Windows app exited early.'}
   try {
     $Health=Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
     $Page=Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -TimeoutSec 3
     if($Health.ok -and $Page.Content.Contains('<div id="root"')){$Ready=$true;break}
   } catch { }
   Start-Sleep -Seconds 1
 }
 if(!$Ready){throw 'Native backend did not start or serve the actual page.'}
 $Key=(Get-Content -LiteralPath (Join-Path $Data 'door.key') -Raw).Trim()
 if(!$Key){throw 'Authenticated door key was not created.'}
 $State=Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/state" -Headers @{'X-U1-Key'=$Key} -TimeoutSec 10
 if(!$State.settings){throw 'Authorized profile state could not be read.'}
 $Denied=Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/state" -SkipHttpErrorCheck -TimeoutSec 5
 if($Denied.StatusCode -lt 400){throw 'Unauthenticated state unexpectedly accessible.'}
 $Window=$false
 for($i=0;$i -lt 15;$i++){$Proc.Refresh();if($Proc.MainWindowHandle -ne [IntPtr]::Zero){$Window=$true;break};Start-Sleep -Milliseconds 500}
 if(!$Window){throw 'Native window did not become visible.'}
 Write-Output 'Windows native app opened, loopback workspace served, and profile authorization verified.'
} finally {
 # Kill only the isolated smoke-test app process tree, not unrelated Electron sessions.
 if(!$Proc.HasExited){& taskkill.exe /PID $Proc.Id /T /F | Out-Null}
 Remove-Item Env:AETHER_DATA_DIR -ErrorAction SilentlyContinue
 Remove-Item Env:PORT -ErrorAction SilentlyContinue
 Remove-Item -LiteralPath $Data -Recurse -Force -ErrorAction SilentlyContinue
}
