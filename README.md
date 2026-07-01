







## Run project

Start up locally: npx pm2 start ecosystem.config.js

pm2 executes and manages the different processes that need to run on each port (websockets relay, mediamtx.exe, next-app)


## MediaMTX

Replace or add the correct "mediamtx" executable in /bin (/bin/mediamtx).

Releases: https://github.com/bluenviron/mediamtx/releases

# Mac M1 (dev)
curl -L https://github.com/bluenviron/mediamtx/releases/download/v1.19.1/mediamtx_v1.19.1_darwin_arm64.tar.gz | tar -xz -C bin/

# Linux amd64 (server)
curl -L https://github.com/bluenviron/mediamtx/releases/download/v1.19.1/mediamtx_v1.19.1_linux_amd64.tar.gz | tar -xz -C bin/