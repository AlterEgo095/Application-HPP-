// PM2 ecosystem — HPP QR Experience (modèle kinshop)
// Lancement : pm2 start /opt/HPP-QR/ecosystem.config.cjs --only hpp-qr
// Persistance : pm2 save (redémarrage auto via pm2-aenews.service)
module.exports = {
  apps: [
    {
      name: 'hpp-qr',
      cwd: '/opt/HPP-QR/.next/standalone',
      script: 'server.js',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_restarts: 10,
      env: {
        NODE_ENV: 'production',
        PORT: '3006',
        HOSTNAME: '127.0.0.1',
        DATABASE_URL: 'file:/opt/HPP-QR/db/custom.db',
      },
      out_file: '/opt/HPP-QR/logs/out.log',
      error_file: '/opt/HPP-QR/logs/error.log',
      merge_logs: true,
      time: true,
    },
  ],
};
