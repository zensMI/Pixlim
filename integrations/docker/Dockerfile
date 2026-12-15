FROM nginx:alpine

COPY integrations/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html manifest.json sw.js /usr/share/nginx/html/
COPY public /usr/share/nginx/html/public
COPY src /usr/share/nginx/html/src

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
