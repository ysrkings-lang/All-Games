# Sends deploy/server-setup/ (PM2 ecosystem + backup scripts + install.sh) to the VPS, then runs install.sh there in an interactive session (so it can ask you
# for the Supabase database host and password, hidden). It asks for the root password TWICE: once to upload, once to run.
$pkg = Join-Path $PSScriptRoot "release\server-setup.tar.gz"
cmd /c "ssh root@66.116.245.101 ""rm -rf /root/jsk-setup && mkdir -p /root/jsk-setup && tar xzf - -C /root/jsk-setup && sed -i 's/\r$//' /root/jsk-setup/install.sh"" < ""$pkg"""
ssh -t root@66.116.245.101 "bash /root/jsk-setup/install.sh"
