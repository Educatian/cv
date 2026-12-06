$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'cv_git_sync.ps1')

$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('cv-sync-tests-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot | Out-Null
function Invoke-TestGit {
  param([string]$Directory, [string[]]$Arguments)
  $result = @(& git -C $Directory @Arguments 2>&1)
  if ($LASTEXITCODE -ne 0) { throw ($result -join "`n") }
  return $result
}
function Assert {
  param([bool]$Condition, [string]$Description)
  if (-not $Condition) { throw "FAILED: $Description" }
}
function Fixture {
  param([string]$Name)
  $root = Join-Path $testRoot $Name
  New-Item -ItemType Directory -Path $root | Out-Null
  & git init --bare --initial-branch=main (Join-Path $root 'remote.git') *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Cannot create test remote' }
  & git clone (Join-Path $root 'remote.git') (Join-Path $root 'author') *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Cannot clone test author' }
  $author = Join-Path $root 'author'
  Invoke-TestGit $author @('config', 'user.name', 'CV sync test') | Out-Null
  Invoke-TestGit $author @('config', 'user.email', 'cv-test@example.invalid') | Out-Null
  Set-Content -LiteralPath (Join-Path $author 'cv.txt') -Value 'approved source'
  Invoke-TestGit $author @('add', 'cv.txt') | Out-Null
  Invoke-TestGit $author @('commit', '-m', 'baseline') | Out-Null
  Invoke-TestGit $author @('push', 'origin', 'main') | Out-Null
  & git clone (Join-Path $root 'remote.git') (Join-Path $root 'writer') *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Cannot clone test writer' }
  $writer = Join-Path $root 'writer'
  Invoke-TestGit $writer @('config', 'user.name', 'CV sync test') | Out-Null
  Invoke-TestGit $writer @('config', 'user.email', 'cv-test@example.invalid') | Out-Null
  return @{Author=$author; Writer=$writer; Root=$root}
}
function Publish {
  param($Fixture, [string]$File = 'cv.txt')
  Set-Content -LiteralPath (Join-Path $Fixture.Author $File) -Value 'new remote source'
  Invoke-TestGit $Fixture.Author @('add', $File) | Out-Null
  Invoke-TestGit $Fixture.Author @('commit', '-m', 'remote correction') | Out-Null
  Invoke-TestGit $Fixture.Author @('push', 'origin', 'main') | Out-Null
}

$f = Fixture 'clean-behind'; Publish $f
Assert (Sync-CvRemote -Root $f.Writer) 'clean writer fast-forwards'
Assert ((Get-Content (Join-Path $f.Writer 'cv.txt')) -eq 'new remote source') 'remote correction retained'
Write-Output 'PASS clean behind: remote CV adopted before generation'

$f = Fixture 'dirty-behind'; Publish $f
Set-Content (Join-Path $f.Writer 'cv.txt') 'unsaved local edit'
$before = (Invoke-TestGit $f.Writer @('rev-parse', 'HEAD')) -join ''
Assert (-not (Sync-CvRemote -Root $f.Writer)) 'dirty behind must stop'
Assert (((Invoke-TestGit $f.Writer @('rev-parse', 'HEAD')) -join '') -eq $before) 'dirty HEAD preserved'
Assert ((Get-Content (Join-Path $f.Writer 'cv.txt')) -eq 'unsaved local edit') 'local CV preserved'
Write-Output 'PASS dirty behind: local edit and HEAD preserved'

$f = Fixture 'diverged'; Publish $f
Set-Content (Join-Path $f.Writer 'local.txt') 'local committed work'
Invoke-TestGit $f.Writer @('add', 'local.txt') | Out-Null
Invoke-TestGit $f.Writer @('commit', '-m', 'local work') | Out-Null
$before = (Invoke-TestGit $f.Writer @('rev-parse', 'HEAD')) -join ''
Assert (-not (Sync-CvRemote -Root $f.Writer)) 'divergence must stop'
Assert (((Invoke-TestGit $f.Writer @('rev-parse', 'HEAD')) -join '') -eq $before) 'no content-discarding merge'
Assert ((Get-Content (Join-Path $f.Author 'cv.txt')) -eq 'new remote source') 'remote remains intact'
Write-Output 'PASS diverged: no merge or remote content loss'

$f = Fixture 'staged'
Set-Content (Join-Path $f.Writer 'other.txt') 'user staged work'
Invoke-TestGit $f.Writer @('add', 'other.txt') | Out-Null
Assert (-not (Sync-CvRemote -Root $f.Writer)) 'existing index must stop'
Assert (((Invoke-TestGit $f.Writer @('diff', '--cached', '--name-only')) -join '') -eq 'other.txt') 'index preserved'
Write-Output 'PASS staged: user index left intact'

$f = Fixture 'fetch-failure'
Invoke-TestGit $f.Writer @('remote', 'set-url', 'origin', (Join-Path $f.Root 'missing.git')) | Out-Null
Assert (-not (Sync-CvRemote -Root $f.Writer)) 'fetch failure must stop'
Assert ((Get-Content (Join-Path $f.Writer 'cv.txt')) -eq 'approved source') 'source preserved on fetch failure'
Write-Output 'PASS fetch failure: unknown remote state cannot publish'

$f = Fixture 'ahead-only'
Set-Content (Join-Path $f.Writer 'cv.txt') 'new local correction'
Invoke-TestGit $f.Writer @('add', 'cv.txt') | Out-Null
Invoke-TestGit $f.Writer @('commit', '-m', 'local correction') | Out-Null
Assert (Sync-CvRemote -Root $f.Writer) 'ahead-only writer may push normally'
Assert ((Get-Content (Join-Path $f.Writer 'cv.txt')) -eq 'new local correction') 'ahead local correction retained'
Write-Output 'PASS ahead only: local correction remains pushable'

$f = Fixture 'untracked-collision'; Publish $f 'new.txt'
Set-Content (Join-Path $f.Writer 'new.txt') 'untracked user work'
Assert (-not (Sync-CvRemote -Root $f.Writer)) 'untracked collision must stop'
Assert ((Get-Content (Join-Path $f.Writer 'new.txt')) -eq 'untracked user work') 'untracked collision preserved'
Write-Output 'PASS untracked collision: Git refuses overwrite'
Write-Output "7 reconciliation scenarios passed; local fixtures: $testRoot"
