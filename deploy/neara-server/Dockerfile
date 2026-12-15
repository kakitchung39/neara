FROM python:3.12-slim
WORKDIR /app
COPY server.py /app/server.py
ENV NEARA_BIND_HOST=0.0.0.0 \
    NEARA_PORT=8443 \
    NEARA_DB_PATH=/data/neara_account.db \
    NEARA_ALLOW_REGISTER=true
EXPOSE 8443/tcp
CMD ["python3", "-u", "/app/server.py"]
