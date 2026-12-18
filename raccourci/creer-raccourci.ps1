# Crée (ou refait) le raccourci « Lancer Circuit automobile » dans 02-PROJETS, à côté des autres raccourcis « Lancer » :
# cible lancer.bat, icône du circuit de Monaco (icone.ico), démarrage réduit.
# L'application s'ouvre dans une fenêtre Chrome en mode application : pas d'identifiant d'application Windows.
# Usage (PowerShell, depuis le dossier du projet) : .\raccourci\creer-raccourci.ps1

$ErrorActionPreference = "Stop"
$projet = Split-Path -Parent $PSScriptRoot
$lnk = Join-Path (Split-Path -Parent $projet) "Lancer Circuit automobile.lnk"

$w = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$w.TargetPath = Join-Path $projet "lancer.bat"
$w.WorkingDirectory = $projet
$w.IconLocation = (Join-Path $projet "icone.ico") + ",0"
$w.WindowStyle = 7
$w.Description = "Circuit automobile : course de F1 autonome sur le circuit de Monaco, en vue subjective"
$w.Save()
"Raccourci : $lnk"
