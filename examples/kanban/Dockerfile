# 원격 서버(릴레이)만 담는다. 작업자 CLI와 구독 로그인은 사용자 PC에 남는다.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build:web && npm run build:server

FROM node:22-slim
WORKDIR /app
COPY --from=build /app/dist/relay ./dist/relay
COPY --from=build /app/dist/web ./dist/web
ENV AGENT_CHAT_BIND=0.0.0.0 AGENT_CHAT_DATA_DIR=/data PORT=8787
RUN mkdir /data && chown node /data
USER node
EXPOSE 8787
CMD ["node", "dist/relay/index.mjs"]
