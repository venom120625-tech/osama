FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/backend

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
# reports/ and logs/ sit next to backend/ (see utils/logger.py, utils/report_generator.py)
RUN mkdir -p /srv/reports /srv/logs /srv/backend/database && chmod 777 /srv/reports /srv/logs /srv/backend/database

EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2", "--proxy-headers", "--forwarded-allow-ips", "*"]
