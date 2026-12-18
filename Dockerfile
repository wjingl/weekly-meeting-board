# 多架构镜像（x86_64 / arm64 通用）构建示例：
#   docker buildx build --platform linux/amd64,linux/arm64 -t meeting-board:latest --push .
FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY static ./static
COPY run.sh ./run.sh

ENV MEETING_HOST=0.0.0.0 \
    MEETING_PORT=8647 \
    MEETING_DATA_DIR=/data \
    ADMIN_USERNAME=admin

VOLUME ["/data"]
EXPOSE 8647

# 容器内监听 8647（与 EXPOSE / CMD 一致；install.sh 以 -p 宿主机端口:8647 映射）
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8647/health')" || exit 1

CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8647"]
