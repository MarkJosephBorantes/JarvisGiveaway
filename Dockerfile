# 1) Build the React app
FROM node:20-alpine AS web
WORKDIR /web
COPY client/package*.json ./
RUN npm install
COPY client/ .
RUN npm run build

# 2) Run the Node.js server (it also serves the React app)
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY server/package*.json ./
RUN npm install --omit=dev
COPY server/ .
COPY --from=web /web/dist ./public
ENV PORT=5490
EXPOSE 5490
CMD ["node", "src/index.js"]
