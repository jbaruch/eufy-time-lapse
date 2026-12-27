FROM mwader/static-ffmpeg:9.0.2-1@sha256:f5d100184884eb3e82b0eb14bb5ebf98da99826ac824989720297fb9ef21c822 AS ffmpeg

FROM node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
COPY --from=ffmpeg /ffmpeg /ffprobe /usr/local/bin/

WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev
COPY src ./src

ARG TIMELAPSE_REVISION=unknown
ENV TIMELAPSE_REVISION=$TIMELAPSE_REVISION
ENV NODE_ENV=production
ENV TIMELAPSE_DATA_DIR=/data
USER node
ENTRYPOINT ["node", "src/cli.ts"]
