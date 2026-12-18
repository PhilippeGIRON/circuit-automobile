@echo off
rem Circuit automobile : l'application dans une fenetre Chrome.
rem La console se reduit des que la fenetre de l'application est la ; la fermer arrete l'application.
rem (-B : pas de __pycache__ a synchroniser par OneDrive)
cd /d "%~dp0"
title Circuit automobile (console)

where python >nul 2>nul
if errorlevel 1 (
  echo Python n'est pas installe sur ce PC : https://www.python.org/downloads/
  pause
  exit /b 1
)
python -c "import flask" >nul 2>nul
if errorlevel 1 (
  echo Installation de Flask...
  python -m pip install --user flask
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
python -B -m circuitauto
if errorlevel 1 pause
