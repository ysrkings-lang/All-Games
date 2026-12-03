// PM2 process file for JSK Rummy on the VPS.
// Start:   pm2 start ecosystem.config.cjs
// Restart: pm2 restart jsk-rummy
// Logs:    pm2 logs jsk-rummy        (the background worker: pm2 logs jsk-worker)
module.exports = {
  apps: [
    {
      name: "jsk-rummy",
      cwd: __dirname,
      script: ".output/server/index.mjs",
      // Reads the private settings from .env (next to this file). Needs Node.js 20.6 or newer.
      node_args: "--env-file=.env",
      env: {
        NODE_ENV: "production",
        // Only reachable from this server; Nginx forwards yeedigames.com traffic to it.
        HOST: "127.0.0.1",
        PORT: "3100",
      },
      max_memory_restart: "400M",
      autorestart: true,
    },
    {
      // Background worker: moves Rummy turns, tournaments, Aviator rounds and Roulette settlement along when nobody has a page open.
      // The file .output/worker.mjs is built together with the web app (npm run build:worker). Run exactly ONE copy.
      name: "jsk-worker",
      cwd: __dirname,
      script: ".output/worker.mjs",
      node_args: "--env-file=.env",
      env: { NODE_ENV: "production" },
      max_memory_restart: "200M",
      autorestart: true,
    },
  ],
};
