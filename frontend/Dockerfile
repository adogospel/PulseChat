FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS builder

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci

COPY . .

RUN npm run build

FROM nginx:alpine@sha256:7fc0fb4af7bf006aeb31aea88069976060f8f0a0a86b667126742cc17f4e31ae

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx.http.conf /etc/nginx/pulsechat/http.conf
COPY nginx.upstream.conf /etc/nginx/pulsechat/upstream.conf
COPY nginx.site.conf /etc/nginx/pulsechat/site.conf
COPY nginx.railway.conf.template /etc/nginx/pulsechat/railway.conf.template
COPY --chmod=755 nginx-railway-entrypoint.sh /docker-entrypoint.d/35-pulsechat-railway.sh

COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80 443

CMD ["nginx", "-g", "daemon off;"]
