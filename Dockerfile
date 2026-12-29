FROM python:3.15-alpine

WORKDIR /app

RUN addgroup -S lumaplay && adduser -S lumaplay -G lumaplay \
    && mkdir -p /data && chown -R lumaplay:lumaplay /data

COPY server.py /app/server.py
COPY www/ /app/www/

ENV HOST=0.0.0.0 \
    PORT=8088 \
    DATA_DIR=/data \
    ALLOW_PRIVATE_PROXY=0

VOLUME ["/data"]
EXPOSE 8088

USER lumaplay

CMD ["python3", "/app/server.py"]
