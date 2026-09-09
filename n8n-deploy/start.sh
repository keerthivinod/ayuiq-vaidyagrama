#!/bin/sh
# Wait for Cloud SQL socket to appear
SOCKET_PATH="/cloudsql/vaidyagrama-booking-agent:us-central1:vaidyagrama-db/.s.PGSQL.5432"
echo "Starting n8n with socket wait logic..."
for i in $(seq 1 30); do
  if [ -S "$SOCKET_PATH" ]; then
    echo "Cloud SQL socket found!"
    break
  fi
  echo "Waiting for Cloud SQL socket ($i/30)..."
  sleep 1
done

# Start n8n
exec n8n start
