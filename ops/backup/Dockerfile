# The daily database copy. INACTIVE TEMPLATE: nothing builds or runs this until the owner approves (docs/BACKUPS.md).
# Build from artifacts/frontier-al after:  npx esbuild script/backup/run.ts --bundle --platform=node --format=cjs --external:pg-native --outfile=dist/backup/run.cjs
FROM node:22-alpine
# pg_dump must be at least as new as the database server.
RUN apk add --no-cache postgresql17-client && adduser -D backup
COPY dist/backup/run.cjs /app/run.cjs
USER backup
CMD ["node", "/app/run.cjs", "daily"]
