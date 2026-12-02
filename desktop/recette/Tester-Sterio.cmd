@echo off
rem Fermer Sterio du Microsoft Store avant.
rem Toujours passer par ce lanceur.
rem Sans lui, les sauvegardes iraient dans Documents\Sterio\Sauvegardes
rem et la rotation (10 archives) pourrait supprimer les vraies.
setlocal
set "STERIO_DATA_DIR=%USERPROFILE%\Documents\Sterio-test\donnees"
set "STERIO_BACKUP_DIR=%USERPROFILE%\Documents\Sterio-test\sauvegardes"
if not exist "%STERIO_DATA_DIR%" mkdir "%STERIO_DATA_DIR%"
if not exist "%STERIO_BACKUP_DIR%" mkdir "%STERIO_BACKUP_DIR%"
if not exist "%~dp0Sterio.exe" (
  echo Sterio.exe est introuvable a cote du lanceur.
  exit /b 1
)
start "" "%~dp0Sterio.exe"
