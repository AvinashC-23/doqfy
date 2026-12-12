FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
FROM nginx:alpine@sha256:dc48b7a872a79fb541ba5081d320b11b549231bc63ba465a7495afaa7d2ebcb8
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/doqfy/browser /usr/share/nginx/html
RUN mkdir -p /tmp/nginx && chown -R nginx:nginx /tmp/nginx /usr/share/nginx/html /var/cache/nginx /var/log/nginx /etc/nginx/conf.d && sed -i -e 's@^pid .*;@pid /tmp/nginx/nginx.pid;@' -e '/^user /d' /etc/nginx/nginx.conf
USER nginx
EXPOSE 8080
