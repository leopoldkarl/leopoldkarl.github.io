<# : Trainingsplaene, Garmin-Abgleich. Doppelklick richtet ihn ein; alles Weitere steht im Fenster.
@echo off
title Trainingsplaene: Garmin-Abgleich
set "TP_QUELLE=%~f0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$o = Join-Path $env:LOCALAPPDATA 'Trainingsplaene'; $null = New-Item -ItemType Directory -Force $o; $s = Join-Path $o 'garmin-abgleich.ps1'; [IO.File]::WriteAllText($s, [IO.File]::ReadAllText($env:TP_QUELLE), (New-Object Text.UTF8Encoding $true)); & $s"
echo.
pause
exit /b
#>

# Holt neue Aktivitäten aus Garmin Connect und schickt sie an die Trainingspläne.
#
# Der Garmin-Schlüssel bleibt auf diesem Computer, verschlüsselt für dieses
# Windows-Konto (DPAPI), und geht nur an Garmin. An die Trainingspläne gehen nur
# die Originaldateien der Aktivitäten, an eine Adresse, die nur zum Einwerfen taugt.
#
# Alles liegt in %LOCALAPPDATA%\Trainingsplaene. Eine geplante Aufgabe startet
# das Skript alle zwei Stunden mit -Still; Administratorrechte braucht es nicht.
# Läuft mit Windows PowerShell 5.1, das zu Windows gehört.

param([switch]$Still)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'      # sonst lädt PowerShell 5.1 sehr langsam
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Adresse = '{{ADRESSE}}'                      # setzt die Seite beim Herunterladen ein
$Garmin = 'https://personal.connectapi.garmin.com'
$Schluesselseite = 'https://connect.garmin.com/app/settings/personalApiToken'
$Aufgabe = 'Trainingsplaene Garmin-Abgleich'

$Ordner = Join-Path $env:LOCALAPPDATA 'Trainingsplaene'
$Skript = Join-Path $Ordner 'garmin-abgleich.ps1'
$SchluesselDatei = Join-Path $Ordner 'garmin-schluessel.txt'
$StandDatei = Join-Path $Ordner 'garmin-stand.json'
$LaufDatei = Join-Path $Ordner 'garmin-lauf.txt'
$Protokoll = Join-Path $Ordner 'garmin-protokoll.txt'

# ---------------------------------------------------------------- Hilfen

# Fehler mit verständlichem Text; $art sagt, was zu tun ist.
function Neuer-Fehler([string]$text, [string]$art) {
  $f = New-Object Exception $text
  $f.Data['art'] = $art
  $f
}

# HTTP-Status eines gescheiterten Aufrufs, 0 ohne Antwort.
function Status-Von($fehler) {
  $antwort = $fehler.Exception.Response
  if ($antwort) { [int]$antwort.StatusCode } else { 0 }
}

# PowerShell 5.1 liest Antworten ohne Zeichensatz nicht als UTF-8.
function Text-Von($antwort) { [Text.Encoding]::UTF8.GetString($antwort.RawContentStream.ToArray()) }

function Klartext([Security.SecureString]$geheim) {
  $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($geheim)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
}

function Notiere([string]$text) {
  $zeilen = @()
  if (Test-Path $Protokoll) { $zeilen = @(Get-Content $Protokoll -Encoding UTF8 | Select-Object -Last 199) }
  Set-Content $Protokoll ($zeilen + "$(Get-Date -Format 'yyyy-MM-dd HH:mm')  $text") -Encoding UTF8
}

function Lies-Stand {
  $s = @{ adresse = $Adresse; zuletzt = $null; gesendet = @() }
  if (Test-Path $StandDatei) {
    $alt = Get-Content $StandDatei -Raw | ConvertFrom-Json
    # Andere Adresse, anderer Empfänger: dann von vorn.
    if ($alt.adresse -eq $Adresse) {
      if ($alt.zuletzt) { $s.zuletzt = [datetime]$alt.zuletzt }
      $s.gesendet = @($alt.gesendet | ForEach-Object { [string]$_ })
    }
  }
  $s
}

function Schreib-Stand($s) {
  $zuletzt = $null
  if ($s.zuletzt) { $zuletzt = $s.zuletzt.ToString('s') }
  @{ adresse = $s.adresse; zuletzt = $zuletzt; gesendet = @($s.gesendet | Select-Object -Last 500) } | ConvertTo-Json | Set-Content $StandDatei -Encoding ASCII
}

# ---------------------------------------------------------------- Garmin

function Hole-Zugang([Security.SecureString]$schluessel) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 -Method Post -Uri "$Garmin/personalapitoken-service/personal-api/personal-api-key/token" -Headers @{ Accept = '*/*'; Authorization = "ApiKey $(Klartext $schluessel)" }
  } catch {
    $status = Status-Von $_
    if (400, 401, 403, 404 -contains $status) { throw (Neuer-Fehler 'Garmin nimmt den Schlüssel nicht an: falsch kopiert, abgelaufen oder gelöscht.' 'schluessel') }
    if ($status -eq 429) { throw (Neuer-Fehler 'Garmin bittet um eine Pause (zu viele Anfragen).' 'warten') }
    throw (Neuer-Fehler "Garmin ist gerade nicht erreichbar ($($_.Exception.Message))" 'warten')
  }
  (Text-Von $r).Trim().Trim('"')
}

function Hole-Liste($kopf, [int]$tage) {
  $von = (Get-Date).AddDays(-$tage).ToString('yyyy-MM-dd')
  $bis = (Get-Date).AddDays(1).ToString('yyyy-MM-dd')
  for ($ab = 0; $ab -lt 1000; $ab += 50) {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 -Headers $kopf -Uri "$Garmin/activitylist-service/activities/search/activities?start=$ab&limit=50&startDate=$von&endDate=$bis"
    $daten = ConvertFrom-Json (Text-Von $r)
    foreach ($feld in 'activities', 'activityList') { if ($daten -isnot [array] -and $daten.$feld) { $daten = $daten.$feld } }
    $seite = @($daten | Where-Object { $_.activityId })
    $seite
    if ($seite.Count -lt 50) { break }
  }
}

# Beim Server melden, dass der Abgleich lebt; $hinweis zeigt die Seite dort an.
function Melde([string]$hinweis) {
  $wohin = $Adresse
  if ($hinweis) { $wohin += "?hinweis=$hinweis" }
  try { $null = Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 -Uri $wohin } catch {
    if ((Status-Von $_) -eq 404) { throw (Neuer-Fehler 'Die Adresse in diesem Programm gilt nicht mehr. Bitte auf der Seite der Trainingspläne neu herunterladen.' 'adresse') }
  }
}

# Alles Neue übertragen; gibt die Anzahl zurück.
function Gleiche-Ab {
  $stand = Lies-Stand
  $jetzt = Get-Date
  $kopf = @{ Accept = 'application/json'; Authorization = "Bearer $(Hole-Zugang (Lies-Schluessel))" }
  # Beim ersten Mal den letzten Monat, sonst zwei Wochen, nach langer Pause mehr.
  $tage = 30
  if ($stand.zuletzt) { $tage = [Math]::Min(90, [Math]::Max(14, ($jetzt - $stand.zuletzt).Days + 3)) }
  $neue = @(Hole-Liste $kopf $tage | Where-Object { $stand.gesendet -notcontains [string]$_.activityId } | Sort-Object startTimeLocal)
  $zip = Join-Path $Ordner 'lieferung.zip'
  $kopf.Accept = 'application/zip, application/x-zip-compressed, application/octet-stream'
  $anzahl = 0
  try {
    foreach ($a in $neue) {
      $id = [string]$a.activityId
      $ladbar = $true
      try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Headers $kopf -Uri "$Garmin/download-service/files/activity/$id" -OutFile $zip } catch {
        # Von Hand eingetragene Aktivitäten haben keine Datei.
        if (400, 404, 410 -contains (Status-Von $_)) { $ladbar = $false } else { throw }
      }
      if ($ladbar) {
        try {
          $null = Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Method Post -Uri $Adresse -InFile $zip -ContentType 'application/zip'
          $anzahl += 1
          if (-not $Still) { Write-Host "  übertragen: $($a.startTimeLocal)  $($a.activityName)" }
        } catch {
          switch (Status-Von $_) {
            404 { throw (Neuer-Fehler 'Die Adresse in diesem Programm gilt nicht mehr. Bitte auf der Seite der Trainingspläne neu herunterladen.' 'adresse') }
            413 { Notiere "Aktivität $id ist zu groß" }
            507 { throw (Neuer-Fehler 'Der Posteingang ist voll. Bitte die Seite der Trainingspläne einmal öffnen, dann geht es weiter.' 'warten') }
            default { throw }
          }
        }
      }
      $stand.gesendet += $id
      Schreib-Stand $stand
    }
  } finally { Remove-Item $zip -ErrorAction SilentlyContinue }
  Melde ''
  $stand.zuletzt = $jetzt
  Schreib-Stand $stand
  $anzahl
}

function Lies-Schluessel { ConvertTo-SecureString (Get-Content $SchluesselDatei -Raw).Trim() }

# ---------------------------------------------------------------- Von selbst

if ($Still) {
  Set-Content $LaufDatei (Get-Date -Format 's') -Encoding ASCII
  try { Notiere "$(Gleiche-Ab) neue Aktivitäten" } catch {
    Notiere $_.Exception.Message
    if ($_.Exception.Data['art'] -eq 'schluessel') { try { Melde 'schluessel' } catch { } }
  }
  exit 0
}

# ---------------------------------------------------------------- Im Fenster

function Frage-Schluessel {
  Write-Host ''
  Write-Host 'Dafür brauchst du einen persönlichen Schlüssel von Garmin:'
  Write-Host "  1. Im Browser öffnet sich gleich $Schluesselseite"
  Write-Host '  2. Dort anmelden, einen Schlüssel anlegen (Gültigkeit am besten ein Jahr) und kopieren.'
  Write-Host '  3. Hier mit einem Rechtsklick einfügen und Enter drücken. Man sieht dabei nur Sternchen.'
  Write-Host 'Der Schlüssel bleibt auf diesem Computer. Gib ihn niemandem weiter.'
  Write-Host ''
  try { Start-Process $Schluesselseite } catch { }
  for ($versuch = 1; $true; $versuch += 1) {
    $s = Read-Host 'Garmin-Schlüssel' -AsSecureString
    $rein = (Klartext $s).Trim()
    if ($rein) {
      $s = ConvertTo-SecureString $rein -AsPlainText -Force
      try {
        $null = Hole-Zugang $s
        ConvertFrom-SecureString $s | Set-Content $SchluesselDatei -Encoding ASCII
        Write-Host 'Der Schlüssel passt.'
        return
      } catch { Write-Host $_.Exception.Message -ForegroundColor Yellow }
    }
    if ($versuch -ge 5) { throw (Neuer-Fehler 'Abgebrochen. Starte das Programm noch einmal, wenn du den Schlüssel hast.' 'abbruch') }
  }
}

function Plane-Ein([bool]$ohneFenster) {
  $programm = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $angaben = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Skript`" -Still"
  if ($ohneFenster) {
    $angaben = "--headless `"$programm`" $angaben"
    $programm = "$env:SystemRoot\System32\conhost.exe"
  }
  $null = Register-ScheduledTask -Force -TaskName $Aufgabe -Description 'Schickt neue Aktivitäten aus Garmin Connect an die Trainingspläne.' `
    -Action (New-ScheduledTaskAction -Execute $programm -Argument $angaben) `
    -Trigger (New-ScheduledTaskTrigger -Once -At (Get-Date).AddHours(2) -RepetitionInterval (New-TimeSpan -Hours 2)) `
    -Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30))
}

# Die Aufgabe einmal laufen lassen und nachsehen, ob sie wirklich läuft.
function Pruefe-Aufgabe {
  Remove-Item $LaufDatei -ErrorAction SilentlyContinue
  Start-ScheduledTask -TaskName $Aufgabe
  for ($i = 0; $i -lt 30; $i += 1) {
    if (Test-Path $LaufDatei) { return $true }
    Start-Sleep -Seconds 1
  }
  $false
}

function Richte-Aufgabe-Ein {
  Write-Host 'Ich richte den Abgleich alle zwei Stunden ein ...'
  $fehler = ''
  foreach ($ohneFenster in $true, $false) {
    try { Plane-Ein $ohneFenster; if (Pruefe-Aufgabe) { return } } catch { $fehler = $_.Exception.Message }
  }
  Notiere "Aufgabe: $fehler"
  throw (Neuer-Fehler "Windows lässt den regelmäßigen Abgleich nicht zu. $fehler Du kannst dieses Programm aber jederzeit selbst starten." 'aufgabe')
}

function Uebertrage {
  Write-Host 'Ich sehe bei Garmin nach ...'
  $n = Gleiche-Ab
  if ($n -eq 0) { Write-Host 'Nichts Neues.' }
  elseif ($n -eq 1) { Write-Host 'Eine Aktivität übertragen.' }
  else { Write-Host "$n Aktivitäten übertragen." }
}

function Entferne {
  Unregister-ScheduledTask -TaskName $Aufgabe -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item $SchluesselDatei, $StandDatei, $LaufDatei, $Protokoll, $Skript -ErrorAction SilentlyContinue
  Write-Host 'Entfernt. Was schon übertragen wurde, bleibt in den Trainingsplänen.'
  Write-Host "Den Schlüssel kannst du bei Garmin löschen: $Schluesselseite"
}

try {
  Write-Host ''
  Write-Host 'Trainingspläne: Aktivitäten von selbst aus Garmin Connect holen' -ForegroundColor Cyan
  $wahl = ''
  if (Test-Path $SchluesselDatei) {
    Write-Host ''
    Write-Host 'Der Abgleich ist auf diesem Computer schon eingerichtet.'
    Write-Host '  1  Jetzt abgleichen'
    Write-Host '  2  Neuen Garmin-Schlüssel eintragen'
    Write-Host '  3  Abgleich entfernen'
    $wahl = (Read-Host 'Auswahl (Enter = 1)').Trim()
  } else { Frage-Schluessel }
  if ($wahl -eq '3') { Entferne }
  else {
    if ($wahl -eq '2') { Frage-Schluessel }
    Uebertrage
    Richte-Aufgabe-Ein
    Write-Host ''
    Write-Host 'Fertig. Neue Aktivitäten kommen ab jetzt von selbst, solange dieser Computer' -ForegroundColor Green
    Write-Host 'immer wieder einmal läuft. Dieses Fenster und die heruntergeladene Datei brauchst du nicht mehr.' -ForegroundColor Green
  }
} catch {
  Write-Host ''
  Write-Host $_.Exception.Message -ForegroundColor Yellow
}
