# Imagen de la API. El contexto de build es la raíz del monorepo (ver docker-compose.yml).
FROM node:20-bookworm-slim

# Prisma necesita OpenSSL en tiempo de ejecución.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dependencias primero para aprovechar la caché de capas.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
RUN npm ci

COPY apps/api apps/api

WORKDIR /app/apps/api

# Genera el cliente Prisma y compila la API.
RUN npx prisma generate && npm run build

ENV NODE_ENV=production
EXPOSE 3000

# Se mantienen las dependencias de desarrollo porque el servicio de migraciones
# reutiliza esta imagen para ejecutar `prisma migrate deploy` y `prisma db seed`.
USER node
CMD ["node", "dist/main"]
