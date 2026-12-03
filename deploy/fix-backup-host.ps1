# Fixes the backup connection on the VPS (Session pooler host + user) and runs one real backup. Asks for the root password ONCE.
$sh = Join-Path $PSScriptRoot "server-setup\fix-db-host.sh"
cmd /c "ssh root@66.116.245.101 ""tr -d '\r' | bash"" < ""$sh"""
