#!/bin/sh
# Creates per-service databases and users on first Postgres boot.
# Passwords come from environment variables (see .env.example / docker-compose.yml).
set -e

CREATE_DB() {
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    -c "CREATE DATABASE $1;" > /dev/null 2>&1 || echo "database $1 already exists"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    -c "CREATE USER $2 WITH PASSWORD '$3';" > /dev/null 2>&1 || echo "user $2 already exists"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$1" \
    -c "GRANT ALL PRIVILEGES ON DATABASE $1 TO $2;"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$1" \
    -c "GRANT ALL ON SCHEMA public TO $2;"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$1" \
    -c "ALTER SCHEMA public OWNER TO $2;"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$1" \
    -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;"
}

CREATE_DB checkout      checkout      "${CHECKOUT_DB_PASSWORD:-checkout_dev_pw}"
CREATE_DB payment       payment       "${PAYMENT_DB_PASSWORD:-payment_dev_pw}"
CREATE_DB "order"       orderuser     "${ORDER_DB_PASSWORD:-order_dev_pw}"
CREATE_DB notification  notification  "${NOTIFICATION_DB_PASSWORD:-notification_dev_pw}"
CREATE_DB dlq           dlq           "${DLQ_DB_PASSWORD:-dlq_dev_pw}"
