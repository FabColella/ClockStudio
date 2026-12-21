@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0\.."
echo === Clock Studio: Safe Release Tag ^& Push ===

git status --porcelain | findstr /r "." >nul
if not errorlevel 1 (
    echo ERROR: Working tree has uncommitted changes. Commit or stash them before releasing.
    exit /b 1
)

for /f "usebackq delims=" %%v in (`node -p "require('./package.json').version"`) do set "CUR_VER=%%v"
for /f "usebackq delims=" %%v in (`node -p "const p = require('./package.json').version.split('.').map(Number); [p[0], p[1], p[2] + 1].join('.')"`) do set "NEXT_VER=%%v"

echo Current version: %CUR_VER%

set "VER=%~1"
if "%VER%"=="" (
    set /p "VER=Enter release version [Enter for %NEXT_VER%]: "
)
if "%VER%"=="" set "VER=%NEXT_VER%"
if /i "%VER:~0,1%"=="v" set "VER=%VER:~1%"

set "TAG=v%VER%"

echo Bumping version to %VER%...
call npm.cmd version "%VER%" --no-git-tag-version
if errorlevel 1 (
    echo ERROR: Failed to bump version in package.json.
    exit /b 1
)

node -e "const fs=require('fs'),p='src/changelog.json',c=JSON.parse(fs.readFileSync(p,'utf8'));if(c[0]&&c[0].version==='Upcoming'){c[0].version='%TAG%';c[0].date=new Date().toISOString().slice(0,10);fs.writeFileSync(p,JSON.stringify(c,null,2)+'\n');}"

git add package.json package-lock.json src/changelog.json
git commit -m "Release %TAG%"
if errorlevel 1 (
    echo ERROR: Failed to commit version bump.
    exit /b 1
)

echo Creating annotated tag %TAG%...
git tag -a "%TAG%" -m "Release %TAG%"
if errorlevel 1 (
    echo ERROR: Failed to create tag.
    exit /b 1
)

echo Pushing branch and tag %TAG% to origin...
git push origin HEAD
git push origin "%TAG%"
if errorlevel 1 (
    echo ERROR: Push failed. Check your Git remote and credentials.
    exit /b 1
)

echo.
echo Release %TAG% pushed! GitHub Actions will now run npm test, publish ClockStudio-Web.zip, and deploy GitHub Pages.
endlocal
