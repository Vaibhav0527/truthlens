FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN apk add --no-cache openssl
RUN npm ci --omit=dev
COPY prisma/package*.json prisma/schema.prisma ./prisma/
RUN npm --prefix prisma install --no-audit && npm --prefix prisma run generate
COPY . .
EXPOSE 4000
CMD ["node", "index.js"]
