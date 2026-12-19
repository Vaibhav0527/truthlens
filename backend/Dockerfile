FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY prisma ./prisma
RUN npm --prefix prisma ci --omit=dev || npm --prefix prisma install --no-audit
RUN npm --prefix prisma run generate
COPY . .
EXPOSE 4000
CMD ["node", "index.js"]
