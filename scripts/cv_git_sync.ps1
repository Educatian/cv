function Sync-CvRemote {
  param(
    [Parameter(Mandatory = $true)][string]$Root,
    [scriptblock]$Log = { param($Message) }
  )
  # Windows PowerShell wraps native stderr as ErrorRecord even on success.
  # Capture it and decide from Git's exit status, not the caller's preference.
  $ErrorActionPreference = 'Continue'

  # Never include someone else's staged changes in an unattended commit.
  $stagedPaths = @(& git -C $Root diff --cached --name-only 2>&1)
  if ($LASTEXITCODE -ne 0 -or $stagedPaths.Count -gt 0) {
    & $Log '[sync] Existing staged changes or an unreadable index; manual reconciliation required.' | Out-Null
    return $false
  }

  $fetchOutput = @(& git -C $Root fetch origin main 2>&1)
  if ($LASTEXITCODE -ne 0) {
    & $Log '[sync] Fetch failed; refusing to generate or push against an unknown remote state.' | Out-Null
    return $false
  }
  $counts = @(& git -C $Root rev-list --left-right --count 'HEAD...origin/main' 2>&1)
  if ($LASTEXITCODE -ne 0 -or $counts.Count -ne 1 -or "$($counts[0])" -notmatch '^\s*(\d+)\s+(\d+)\s*$') {
    & $Log '[sync] Cannot compare HEAD with origin/main; manual reconciliation required.' | Out-Null
    return $false
  }
  $aheadCount = [int]$Matches[1]
  $behindCount = [int]$Matches[2]
  if ($behindCount -eq 0) { return $true }
  if ($aheadCount -gt 0) {
    & $Log '[sync] Local and remote history have diverged; preserving both histories without merging or pushing.' | Out-Null
    return $false
  }
  $trackedChanges = @(& git -C $Root status --porcelain --untracked-files=no 2>&1)
  if ($LASTEXITCODE -ne 0 -or $trackedChanges.Count -gt 0) {
    & $Log '[sync] Remote changes and local tracked edits coexist; preserving local files for manual reconciliation.' | Out-Null
    return $false
  }
  $mergeOutput = @(& git -C $Root merge --ff-only origin/main 2>&1)
  if ($LASTEXITCODE -ne 0) {
    & $Log '[sync] Fast-forward refused; no reset, stash, content-discarding merge or push attempted.' | Out-Null
    return $false
  }
  & $Log "[sync] Fast-forwarded $behindCount remote commit(s) before generation." | Out-Null
  return $true
}
