# Copies the NEWEST database backup (public schema + sign-in accounts) from the VPS to a folder on this PC, for a test restore. Asks for the root password once.
# The files hold player data: keep them out of the project and Git, and delete them after the test.   Usage:  .\deploy\fetch-backup.ps1 -To D:\jsk-restore-test
param([Parameter(Mandatory = $true)][string]$To)
New-Item -ItemType Directory -Force $To | Out-Null
$tgz = Join-Path $To "latest-backup.tgz"
cmd /c "ssh root@66.116.245.101 ""cd /root/jsk-db-backups && tar czf - `$(ls -t jsk-db-*.sql.gz | head -n1) `$(ls -t jsk-auth-*.sql.gz | head -n1)"" > ""$tgz"""
tar xzf $tgz -C $To
Remove-Item $tgz
Get-ChildItem $To -Filter "jsk-*.sql.gz" | ForEach-Object { "{0,12:N0} bytes  {1}" -f $_.Length, $_.Name }
