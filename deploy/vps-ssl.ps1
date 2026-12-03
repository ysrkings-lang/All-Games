# Sends vps-ssl.sh to the VPS and runs it there (asks for the root password once).
$script = Join-Path $PSScriptRoot "vps-ssl.sh"
Get-Content -Raw $script | ssh root@66.116.245.101 "tr -d '\r' | bash"
