FROM node:22.21.1-alpine
WORKDIR /srv
RUN mkdir /data /gate && chown node:node /data /gate
COPY build-compute.cjs build-store.cjs build-worker.cjs builds.test.cjs server.cjs server.test.cjs worker.cjs worker.test.cjs app.js style.css index.html ./
USER node
COPY entry.html entry.js ./
RUN node --check entry.js
RUN node --check app.js && node --test server.test.cjs worker.test.cjs builds.test.cjs
ARG COMMIT
ENV REVIEW_COMMIT=$COMMIT REVIEW_GATE_FILE=/gate/active REVIEW_DB_PATH=/data/review.sqlite
EXPOSE 3300
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:3300/review/health').then(async r=>{if(!(await r.json()).ok) process.exit(1)})"
CMD ["node", "server.cjs"]
