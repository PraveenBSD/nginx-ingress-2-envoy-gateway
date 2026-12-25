FROM python:3.12-slim
RUN pip install --no-cache-dir fastapi==0.115.14 uvicorn==0.34.3
WORKDIR /app
COPY app.py .
USER 65534
CMD ["uvicorn","app:app","--host","0.0.0.0","--port","8080","--no-proxy-headers"]
