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
      env: {
        WS_RELAY_PORT: 3001,
      },
    },
    {
      name: 'mediamtx',
      script: './bin/mediamtx',   // executable is in bin/
      args: './mediamtx.yml',     // config is in root
      cwd: './',
    }
  ],
};
