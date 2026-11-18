FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache chromium
COPY package.json ./
COPY .env ./
COPY dist ./dist
EXPOSE 3000
CMD ["node", "dist/boot.js"]
