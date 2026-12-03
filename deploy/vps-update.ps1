# Sends the new build to the VPS and runs the swap script there (asks for the root password once).
$pkg = Join-Path $PSScriptRoot "release\app-update.tar.gz"
cmd /c "ssh root@66.116.245.101 ""rm -rf /root/jsk-upd && mkdir -p /root/jsk-upd && tar xzf - -C /root/jsk-upd && tr -d '\r' < /root/jsk-upd/vps-update.sh | bash"" < ""$pkg"""
