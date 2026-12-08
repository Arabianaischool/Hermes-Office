FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production OFFICE_HOST=0.0.0.0 OFFICE_PORT=8787
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY server ./server
RUN mkdir /data && chown node:node /data
EXPOSE 8787
CMD ["node", "server/index.mjs"]
