module.exports = {
  apps: [
    {
      name: 'next-app',
      script: 'npm',
      args: 'run start',
      env: {
        PORT: 3000,
        NODE_ENV: 'production',
      },
    },
    {
      name: 'ws-relay',
      script: 'ts-node',
      args: 'relay/index.ts',
      cwd: './', // so dotenv finds the .env at the project root under PM2
      env: {
        WS_RELAY_PORT: 3001,
      },
    },
    {
      name: 'mediamtx',
      script: './bin/mediamtx',   // executable is in bin/
      args: './mediamtx.yml',     // config is in root
      cwd: './',
    },
    {
      name: 'pool-thumbnails',
      script: 'ts-node',
      args: 'relay/pool-thumbnails.ts',
      cwd: './', // so dotenv finds the .env at the project root under PM2
      env: {
        POOL_THUMB_PORT: 3002,
      },
    },
  ],
};
