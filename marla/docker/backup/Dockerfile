# Same major version as the database, so pg_dump always understands it.
FROM postgres:16-alpine
RUN apk add --no-cache bash curl openssl && mkdir /backups && chown postgres:postgres /backups
COPY backup.sh /usr/local/bin/marla-backup
RUN sed -i 's/\r$//' /usr/local/bin/marla-backup && chmod 755 /usr/local/bin/marla-backup
USER postgres
ENTRYPOINT ["marla-backup"]
CMD ["loop"]
