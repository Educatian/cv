#requires -version 5
<#
  update_sites_now.ps1 - interactive "update both sites" runner (double-click via desktop shortcut).

  Reads the CANONICAL CV docx (the one the Desktop CV shortcut points to:
  ...\_projects\cv\CV_202605_MOON.docx) and refreshes both GitHub Pages sites.

  Step 1  Research analytics: refresh assets/research-analytics{,-scholar}.json
          from Google Scholar (Playwright scrape, best-effort) + OpenAlex
          (author + works, merged). app.js fetches research-analytics.json to
          render the live citation/metrics dashboard; cv_autopush (Step 2) then
          commits the regenerated files alongside site-data.
  Step 2  Abstracts: rebuild assets/publication-abstracts.json from the docx
          DOIs (OpenAlex/Crossref/landing + manual overrides), then a best-effort
          Playwright recovery pass (hard 300s timeout) for abstracts the base
          fetch can't reach (e.g. Taylor & Francis landing pages that 403 the
          requests scraper). cv_autopush (Step 3) commits the refreshed file.
  Step 3  CV  (Educatian/cv): reuse the canonical cv_autopush.ps1 pipeline
          (Word-lock guard -> regenerate site-data from docx -> sanity check
           -> commit [incl. refreshed analytics + abstracts] -> push; syncs with
           origin/main first and stops on a conflict).
  Step 4  Lab (Educatian/adie): sync with origin/main first (fast-forward or
          rebase; stops without pushing on a conflict), then refresh the bundled
          fallback cv-site-data.{json,js} from CV's freshly generated json
          -> commit -> push. The live lab page
          already auto-syncs from CV's live data on load; this keeps the repo and
          the offline/file:// fallback current too.

  Safe to run anytime: each step pushes only when something actually changed.
#>

$ErrorActionPreference = 'Continue'
$cvRoot      = Split-Path -Parent $PSScriptRoot                       # ...\_projects\cv
$projectsDir = Split-Path -Parent $cvRoot                            # ...\_projects
$adieRoot    = Join-Path $projectsDir 'adie'                         # ...\_projects\adie

function Section($t) { Write-Host ""; Write-Host "==== $t ====" -ForegroundColor Cyan }

function Stop-Update([string]$message) {
  Write-Host ""
  Write-Host "  UPDATE STOPPED" -ForegroundColor Red
  Write-Host "  $message" -ForegroundColor Red
  Write-Host "  No stale CV data was copied to the Lab site." -ForegroundColor Yellow
  Write-Host ""
  Read-Host "  Press Enter to close"
  exit 1
}

Write-Host ""
Write-Host "  Update CV + Lab websites from the canonical CV docx" -ForegroundColor White
$docx = Join-Path $cvRoot 'CV_202605_MOON.docx'
$lockMarker = Join-Path $cvRoot "~`$_202605_MOON.docx"
Write-Host "  $docx" -ForegroundColor DarkGray

# Fail fast before the slow analytics/abstract steps. Previously, running the
# shortcut while Word was open let cv_autopush skip the CV refresh, after which
# Step 4 copied the old generated JSON to the Lab repo and the runner still said
# "Done." The second file-handle check also catches Word mid-save even when its
# temporary lock marker is late or missing.
if (-not (Test-Path -LiteralPath $docx)) {
  Stop-Update "Canonical CV not found: $docx"
}
# Word can leave its `~$...` marker behind after Word exits or crashes. Treat
# that marker as active only while WINWORD is actually running; the exclusive
# file probe below remains the final authority if Word is mid-save.
$wordRunning = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue).Count -gt 0
if (Test-Path -LiteralPath $lockMarker) {
  if ($wordRunning) {
    Stop-Update "The CV is open in Microsoft Word. Save and close Word, then run this updater again."
  }
  Write-Host "  Ignoring stale Word lock marker; WINWORD is not running." -ForegroundColor Yellow
}
$docxProbe = $null
try {
  $docxProbe = [IO.File]::Open($docx, 'Open', 'Read', 'None')
  $docxProbe.Close()
} catch {
  if ($docxProbe) { $docxProbe.Dispose() }
  Stop-Update "The CV file is still being written or locked. Save and close Word, then run this updater again."
}

# -------------------------------------------------- Step 1: Research analytics
Section "Step 1/4  Research analytics  (OpenAlex + Google Scholar)"
$scholarMjs = Join-Path $PSScriptRoot 'update_research_analytics_scholar.mjs'
$openalexPy = Join-Path $PSScriptRoot 'update_research_analytics.py'

# 1a. Google Scholar (Playwright). Best-effort: Google may serve a bot
#     challenge or simply be slow. Run it in a background job with a hard
#     180s timeout so a hung scrape never blocks the whole update; on
#     failure/timeout we keep the previously-captured scholar JSON and still
#     refresh OpenAlex below. Validated Scholar captures supply citation metrics;
#     OpenAlex supplies separate metadata and acts as an explicitly labeled fallback.
if (Test-Path -LiteralPath $scholarMjs) {
  Write-Host "  Google Scholar scrape (Playwright, up to 180s)..." -ForegroundColor DarkGray
  $job = Start-Job -ScriptBlock {
    param($root, $mjs)
    Set-Location -LiteralPath $root
    & node $mjs 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Scholar capture failed; previous verified file retained." }
  } -ArgumentList $cvRoot, $scholarMjs
  if (Wait-Job $job -Timeout 180) {
    Receive-Job $job -ErrorAction Continue | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
    if ($job.State -eq 'Completed') { Write-Host "  Scholar data refreshed." -ForegroundColor Green }
    else { Write-Host "  Scholar capture failed; keeping previous verified data." -ForegroundColor Yellow }
  } else {
    Stop-Job $job 2>&1 | Out-Null
    Write-Host "  Scholar scrape timed out (>180s); keeping previous Scholar data." -ForegroundColor Yellow
  }
  Remove-Job $job -Force 2>&1 | Out-Null
} else {
  Write-Host "  Scholar scraper not found ($scholarMjs); skipping." -ForegroundColor Yellow
}

# 1b. OpenAlex + merge -> assets/research-analytics.json (fetched by app.js).
if (Test-Path -LiteralPath $openalexPy) {
  Write-Host "  OpenAlex author + works refresh..." -ForegroundColor DarkGray
  & py $openalexPy 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
  if ($LASTEXITCODE -eq 0) { Write-Host "  Research analytics refreshed." -ForegroundColor Green }
  else { Write-Host "  OpenAlex refresh failed (network?); site keeps prior analytics." -ForegroundColor Red }
} else {
  Write-Host "  OpenAlex script not found ($openalexPy); skipping." -ForegroundColor Yellow
}

# --------------------------------------------------- Step 2: Publication abstracts
Section "Step 2/4  Publication abstracts  (OpenAlex/Crossref + Playwright recovery)"
$absPy  = Join-Path $PSScriptRoot 'update_publication_abstracts.py'
$absMjs = Join-Path $PSScriptRoot 'update_publication_abstracts_playwright.mjs'

# 2a. Base pass: docx DOIs -> OpenAlex/Crossref/landing metadata + manual
#     overrides (assets/publication-abstract-overrides.json). Quick; runs `py`
#     (Python311 w/ python-docx), NOT bare `python` which the hermes-agent venv
#     shadows on PATH.
if (Test-Path -LiteralPath $absPy) {
  Write-Host "  Base abstract refresh (docx DOIs -> OpenAlex/Crossref/landing + overrides)..." -ForegroundColor DarkGray
  & py $absPy 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
  if ($LASTEXITCODE -eq 0) { Write-Host "  Base abstracts refreshed." -ForegroundColor Green }
  else { Write-Host "  Base abstract refresh failed; keeping prior abstracts." -ForegroundColor Red }

  # 2b. Playwright recovery for abstracts the base pass couldn't fetch (e.g. a
  #     T&F landing page that 403s the requests scraper). Best-effort in a
  #     background job with a hard 300s timeout so a slow/blocked scrape never
  #     hangs the double-click. The script writes the full JSON after each
  #     recovered DOI, so a timeout stop always leaves a complete, valid file;
  #     overrides applied in 2a already cover the papers that stay unreachable.
  if (Test-Path -LiteralPath $absMjs) {
    Write-Host "  Playwright abstract recovery (up to 300s)..." -ForegroundColor DarkGray
    $absJob = Start-Job -ScriptBlock {
      param($root, $mjs)
      Set-Location -LiteralPath $root
      & node $mjs 2>&1
    } -ArgumentList $cvRoot, $absMjs
    if (Wait-Job $absJob -Timeout 300) {
      Receive-Job $absJob | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
      Write-Host "  Abstract recovery done." -ForegroundColor Green
    } else {
      Stop-Job $absJob 2>&1 | Out-Null
      Write-Host "  Abstract recovery timed out (>300s); base/overrides still applied." -ForegroundColor Yellow
    }
    Remove-Job $absJob -Force 2>&1 | Out-Null
  }
} else {
  Write-Host "  Abstract script not found ($absPy); skipping." -ForegroundColor Yellow
}

# ---------------------------------------------------------------- Step 3: CV
Section "Step 3/4  CV site  ->  https://educatian.github.io/cv/"
$cvAutopush = Join-Path $PSScriptRoot 'cv_autopush.ps1'
if (Test-Path -LiteralPath $cvAutopush) {
  $log = Join-Path $cvRoot ("logs\cv-autopush-" + (Get-Date -Format 'yyyyMM') + ".log")
  $logLinesBefore = if (Test-Path -LiteralPath $log) { @(Get-Content -LiteralPath $log).Count } else { 0 }
  & $cvAutopush
  $newLogLines = @()
  if (Test-Path -LiteralPath $log) {
    $newLogLines = @(Get-Content -LiteralPath $log | Select-Object -Skip $logLinesBefore)
    Write-Host "  --- recent CV pipeline log ---" -ForegroundColor DarkGray
    $newLogLines | Select-Object -Last 12 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
  }
  $cvSucceeded = @($newLogLines | Where-Object {
    $_ -match '\[autopush\] SUCCESS \(' -or $_ -match '\[autopush\] nothing to push$'
  }).Count -gt 0
  if (-not $cvSucceeded) {
    Stop-Update "The CV pipeline did not complete successfully. Review the log above, fix the reported issue, and run the updater again."
  }
} else {
  Stop-Update "CV pipeline script not found: $cvAutopush"
}

# --------------------------------------------------------------- Step 4: Lab
Section "Step 4/4  Lab site  ->  https://educatian.github.io/adie/"
$genJson = Join-Path $cvRoot 'assets\site-data.generated.json'
if (-not (Test-Path -LiteralPath $genJson)) {
  Stop-Update "CV generated data not found: $genJson"
} elseif (-not (Test-Path -LiteralPath $adieRoot)) {
  Stop-Update "Lab repository not found: $adieRoot"
} else {
  # Bring the Lab clone up to origin/main BEFORE writing anything, the same way
  # cv_autopush.ps1 does. Newer Lab work on GitHub must never be discarded:
  # fast-forward when possible, rebase unpushed local commits otherwise, and
  # stop without pushing if the two sides conflict.
  $labData = @('assets/data/cv-site-data.json', 'assets/data/cv-site-data.js')
  Set-Location -LiteralPath $adieRoot
  $branch = & git rev-parse --abbrev-ref HEAD
  if ($branch -ne 'main') {
    Stop-Update "The Lab repository is on '$branch', not main. Nothing was pushed. Switch $adieRoot to main, then run the updater again."
  }
  & git fetch origin 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
  if ($LASTEXITCODE -ne 0) {
    Stop-Update "Could not fetch the Lab repository. Check the network or GitHub credentials, then run the updater again."
  }

  # Leftovers from an interrupted run would block the sync. Both files are
  # rebuilt below, so reset them.
  & git checkout HEAD -- $labData 2>&1 | Out-Null

  $behind = (& git rev-list "HEAD..origin/main" --count) -as [int]
  $ahead = (& git rev-list "origin/main..HEAD" --count) -as [int]
  if ($behind -gt 0 -and $ahead -eq 0) {
    # Uncommitted edits are kept. Git refuses, changing nothing, if the remote
    # also changed one of those files.
    Write-Host "  Lab clone is $behind commit(s) behind GitHub; fast-forwarding." -ForegroundColor DarkGray
    & git merge --ff-only origin/main 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
    if ($LASTEXITCODE -ne 0) {
      Stop-Update "Lab CONFLICT: uncommitted edits in $adieRoot overlap newer changes on GitHub. Nothing was changed or pushed. Commit or undo those edits, then run the updater again."
    }
  } elseif ($behind -gt 0) {
    # Rebase needs a clean tree. Autostash is safe only when the uncommitted
    # files are untouched by every commit on either side.
    $base = & git merge-base HEAD origin/main
    $moved = @(& git diff --name-only $base origin/main) + @(& git diff --name-only $base HEAD)
    $overlap = @(& git diff --name-only HEAD | Where-Object { $moved -contains $_ })
    if ($overlap.Count -gt 0) {
      Stop-Update "Lab CONFLICT: uncommitted edits in $adieRoot overlap committed changes ($($overlap -join ', ')). Nothing was changed or pushed. Commit or undo those edits, then run the updater again."
    }
    Write-Host "  Lab clone is $behind behind and $ahead ahead of GitHub; rebasing." -ForegroundColor DarkGray
    & git rebase --autostash origin/main 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
    if ($LASTEXITCODE -ne 0) {
      & git rebase --abort 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
      Stop-Update "Lab CONFLICT: unpushed commits in $adieRoot conflict with newer changes on GitHub. The rebase was undone and nothing was pushed. Run 'git rebase origin/main' there, resolve the conflict, then run the updater again."
    }
  }

  $json   = [IO.File]::ReadAllText($genJson, [Text.Encoding]::UTF8)
  $dstJson = Join-Path $adieRoot 'assets\data\cv-site-data.json'
  $dstJs   = Join-Path $adieRoot 'assets\data\cv-site-data.js'

  # JSON: UTF-8 no BOM (matches existing). JS: UTF-8 BOM + window assignment wrapper.
  [IO.File]::WriteAllText($dstJson, $json, (New-Object Text.UTF8Encoding($false)))
  $js = "window.__cvSiteData = " + $json + "`r`n;`r`n"
  [IO.File]::WriteAllText($dstJs, $js, (New-Object Text.UTF8Encoding($true)))

  & git add $labData 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Stop-Update "Could not stage the refreshed Lab fallback data."
  }
  $staged = & git diff --cached --name-only -- $labData
  if (-not $staged) {
    Write-Host "  Lab fallback already current; nothing to commit." -ForegroundColor Green
  } else {
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm'
    & git commit -m "Refresh bundled CV data fallback ($ts)" -- $labData 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
    if ($LASTEXITCODE -ne 0) {
      Stop-Update "Could not commit the refreshed Lab fallback data."
    }
  }

  # A plain push: if origin/main moved since the fetch above, GitHub rejects it
  # and the next run syncs first.
  $ahead = (& git rev-list "origin/main..HEAD" --count) -as [int]
  if ($ahead -gt 0) {
    & git push origin main 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
    if ($LASTEXITCODE -eq 0) { Write-Host "  Lab repo pushed ($ahead commit(s))." -ForegroundColor Green }
    else { Stop-Update "Lab push failed; the commit is kept locally. Check the network or GitHub credentials, then run the updater again." }
  } else {
    Write-Host "  Nothing to push to the Lab repo." -ForegroundColor Green
  }
}

Set-Location -LiteralPath $cvRoot
Write-Host ""
Write-Host "  Done. Changes go live in ~1-2 min:" -ForegroundColor Green
Write-Host "    CV  : https://educatian.github.io/cv/"
Write-Host "    Lab : https://educatian.github.io/adie/"
Write-Host ""
Read-Host "  Press Enter to close"
