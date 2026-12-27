param(
  [string]$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path,
  # Do everything except the final push (the commit stays local).
  [switch]$NoPush
)

$ErrorActionPreference = "Continue"
Set-Location -LiteralPath $Root

$logDir = Join-Path $Root "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir ("cv-autopush-" + (Get-Date -Format 'yyyyMM') + ".log")

function L([string]$msg) {
  $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $msg"
  Add-Content -LiteralPath $log -Value $line
}

L "[autopush] start"

$docx = Join-Path $Root "CV_202605_MOON.docx"
$lockMarker = Join-Path $Root "~`$_202605_MOON.docx"

# Word can leave its `~$...` marker behind after Word exits or crashes. Treat
# that marker as active only while WINWORD is actually running; the exclusive
# file probe below remains the final authority if Word is mid-save.
$wordRunning = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue).Count -gt 0
if (Test-Path -LiteralPath $lockMarker) {
  if ($wordRunning) {
    L "[autopush] Word lock marker present while WINWORD is running; skip"
    return
  }
  L "[autopush] ignoring stale Word lock marker; WINWORD is not running"
}

# Probe file handle — Word may be mid-write right now.
try {
  $fs = [IO.File]::Open($docx, 'Open', 'Read', 'None')
  $fs.Close()
} catch {
  L "[autopush] docx file lock; skip and retry next cycle"
  return
}

# --- Bring local main up to origin/main BEFORE generating anything. --------
# Remote work (merged PRs, the Actions regeneration commit) must never be
# discarded. Fast-forward when possible, rebase unpushed local commits
# otherwise, and stop without pushing if the two sides conflict.
$branch = & git rev-parse --abbrev-ref HEAD
if ($branch -ne 'main') {
  L "[autopush] on branch '$branch', not main; stop"
  return
}

& git fetch origin 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  L "[autopush] fetch failed; stop without pushing"
  return
}

# Leftovers from an earlier generator run (e.g. the biweekly refresh) would
# block the sync. They are rebuilt below, so reset them: the data files always,
# a page only when its data version stamp is the sole difference.
& git checkout HEAD -- assets/site-data.generated.json assets/site-data.js 2>&1 | Out-Null
foreach ($page in @('index.html', 'publication.html')) {
  $edits = @(& git diff -U0 HEAD -- $page | Where-Object {
    $_ -match '^[+-]' -and $_ -notmatch '^(\+\+\+|---) ' -and $_ -notmatch 'src="assets/site-data\.js'
  })
  if ($edits.Count -eq 0) { & git checkout HEAD -- $page 2>&1 | Out-Null }
}

$behind = (& git rev-list "HEAD..origin/main" --count) -as [int]
$ahead = (& git rev-list "origin/main..HEAD" --count) -as [int]
if ($behind -gt 0 -and $ahead -eq 0) {
  # Uncommitted edits (e.g. the docx) are kept. Git refuses, changing nothing,
  # if the remote also changed one of those files.
  L "[autopush] $behind commit(s) behind origin/main; fast-forwarding"
  & git merge --ff-only origin/main 2>&1 | ForEach-Object { L "[sync] $_" }
  if ($LASTEXITCODE -ne 0) {
    L "[autopush] CONFLICT: local edits overlap remote changes; stop without pushing"
    return
  }
} elseif ($behind -gt 0) {
  # Rebase needs a clean tree. Autostash is safe only when the uncommitted
  # files are untouched by every commit on either side.
  $base = & git merge-base HEAD origin/main
  $moved = @(& git diff --name-only $base origin/main) + @(& git diff --name-only $base HEAD)
  $overlap = @(& git diff --name-only HEAD | Where-Object { $moved -contains $_ })
  if ($overlap.Count -gt 0) {
    L "[autopush] CONFLICT: uncommitted edits overlap committed changes ($($overlap -join ', ')); stop without pushing"
    return
  }
  L "[autopush] $behind behind, $ahead ahead of origin/main; rebasing"
  & git rebase --autostash origin/main 2>&1 | ForEach-Object { L "[sync] $_" }
  if ($LASTEXITCODE -ne 0) {
    & git rebase --abort 2>&1 | ForEach-Object { L "[sync] $_" }
    L "[autopush] CONFLICT: rebase onto origin/main failed and was undone; stop without pushing"
    return
  }
}

# The generator also stamps a data version into these pages. Commit that stamp
# with the data, but never sweep up someone's unfinished page edits.
$generated = @('assets/site-data.generated.json', 'assets/site-data.js')
$dirtyPages = @(& git diff --name-only HEAD -- index.html publication.html)
if ($dirtyPages.Count -eq 0) {
  $generated += @('index.html', 'publication.html')
} else {
  L "[autopush] uncommitted page edits left alone: $($dirtyPages -join ', ')"
}

# --- Always regenerate site-data and sanity-check parser output. ----------
# Rationale: docx mtime can lag actual edits (Word buffers saves) and the
# parser can race on a half-flushed file. Regenerating every cycle and
# verifying the publication count matches the docx's declared `(n = N)` is
# cheap insurance against silently-dropped entries (e.g. [57] CHAT-anchored
# was missed once on 2026-05-28 due to this exact race).
L "[autopush] regenerating site-data"
# Use the `py` launcher (-> Python311 with python-docx), not bare `python`:
# the hermes-agent venv now shadows `python` on PATH and lacks python-docx.
& py scripts/generate_site_data.py --cv "$docx" 2>&1 | ForEach-Object { L "[gen] $_" }
if ($LASTEXITCODE -ne 0) {
  L "[autopush] generate_site_data.py FAILED; abort"
  return
}

# Sanity check: parsed publication count must equal the (n = N) declared in
# the docx's "International and Peer-reviewed" header. If they disagree, the
# parser dropped an entry — abort so we never push a corrupted site.
$sanity = & py -c @"
import json, re, sys
from pathlib import Path
from docx import Document

doc = Document(r'''$docx''')
paras = [p.text for p in doc.paragraphs if p.text.strip()]

def find_header_count(prefix):
    for p in paras:
        m = re.match(rf'{re.escape(prefix)}\s*[\[\(]n\s*=\s*(\d+)[\]\)]', p)
        if m:
            return int(m.group(1))
    return None

declared_intl = find_header_count('International and Peer-reviewed')
declared_wp_total = find_header_count('WORKING PAPERS')

data = json.loads(Path('assets/site-data.generated.json').read_text(encoding='utf-8'))
intl = sum(1 for r in data['completeJournalArticles'] if r['category'] == 'International')
wp_total = data['workingPaperSummary']['total']

print(f'intl declared={declared_intl} parsed={intl}; wp declared={declared_wp_total} parsed={wp_total}')
errors = []
if declared_intl is not None and intl != declared_intl:
    errors.append(f'International journals: declared {declared_intl} != parsed {intl}')
if declared_wp_total is not None and wp_total != declared_wp_total:
    errors.append(f'Working papers: declared {declared_wp_total} != parsed {wp_total}')
if errors:
    for e in errors: print(f'MISMATCH: {e}', file=sys.stderr)
    raise SystemExit(2)
"@ 2>&1
L "[sanity] $sanity"
if ($LASTEXITCODE -ne 0) {
  L "[autopush] SANITY CHECK FAILED -- parsed count != docx (n=N); not pushing"
  # Revert generated files so next run starts clean
  & git checkout -- $generated 2>&1 | Out-Null
  return
}

# --- Anything to commit? --------------------------------------------------
# Any of: docx changed, regenerated assets/site-data.* differ from HEAD, the
# research-analytics JSON was refreshed by update_sites_now.ps1 (Step 1), or the
# publication abstracts were refreshed (Step 2 of update_sites_now / biweekly).
# The analytics/abstract files only change when their refresh ran, so unattended
# biweekly cycles stage nothing extra here.
& git add CV_202605_MOON.docx $generated assets/research-analytics.json assets/research-analytics-scholar.json assets/publication-abstracts.json assets/publication-abstract-overrides.json 2>&1 | Out-Null

$staged = & git diff --cached --name-only
if (-not $staged) {
  L "[autopush] no diff vs HEAD; nothing to commit"
} else {
  $stagedList = ($staged -join ', ')
  L "[autopush] staged: $stagedList"
  $ts = Get-Date -Format 'yyyy-MM-dd HH:mm'
  $msg = "Update CV docx, site-data, research analytics, and abstracts (autopush $ts)"
  & git commit -m $msg 2>&1 | ForEach-Object { L "[commit] $_" }
  if ($LASTEXITCODE -ne 0) {
    L "[autopush] commit failed; abort"
    return
  }
}

# --- Push if ahead. -------------------------------------------------------
$ahead = (& git rev-list "origin/main..HEAD" --count) -as [int]
if ($ahead -le 0) {
  L "[autopush] nothing to push"
  return
}

if ($NoPush) {
  L "[autopush] -NoPush: $ahead commit(s) ready, not pushed"
  return
}

# A plain push: if origin/main moved since the fetch above, it is rejected and
# the next cycle syncs first.
& git push origin main 2>&1 | ForEach-Object { L "[push] $_" }
if ($LASTEXITCODE -ne 0) {
  L "[autopush] push failed (will retry next cycle)"
  return
}

L "[autopush] SUCCESS ($ahead commit(s) pushed)"
