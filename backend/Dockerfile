FROM python:3.12-slim AS build
WORKDIR /srv
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1 PYTHONDONTWRITEBYTECODE=1
RUN python -m venv /venv
ENV PATH=/venv/bin:$PATH
COPY requirements.txt .
RUN pip install -r requirements.txt
# The search model is part of the image, so starting needs no download and no internet access.
COPY app/ app/
RUN MODEL_CACHE_DIR=/models EMBEDDING_PROVIDER=local python -c "from app.ai.embeddings import LocalEmbedder; LocalEmbedder()"

FROM python:3.12-slim
WORKDIR /srv
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 MODEL_CACHE_DIR=/models HF_HUB_OFFLINE=1
RUN useradd --system --uid 10001 --home /srv app
COPY --from=build /venv /venv
COPY --from=build --chown=app /models /models
COPY app/ app/
USER app
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health/ready', timeout=4)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-server-header", "--timeout-graceful-shutdown", "25"]
