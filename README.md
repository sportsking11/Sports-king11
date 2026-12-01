# SPORTS KING — virtual-points demo

This starter website is for sports predictions using **virtual demo points only**. It does not support real-money betting, deposits, withdrawals, cash prizes, odds or payment processing.

## Run locally
1. Install Node.js 20 or newer.
2. In this folder run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set a private `ADMIN_ID`, a strong `ADMIN_PASSWORD`, and a long random `SESSION_SECRET`.
5. Run `npm start` and open `http://localhost:3000`.

## Deploy
Deploy this Node.js app on a host that supports persistent storage. Set these environment variables in the host:
- `ADMIN_ID`: your chosen private admin login ID
- `ADMIN_PASSWORD`: your strong admin password
- `SESSION_SECRET`: long random secret
- `DATA_DIR`: persistent volume mount path, e.g. `/app/data`
- `NODE_ENV`: `production`

Attach a persistent volume at the same path as `DATA_DIR`; SQLite stores users and sessions there. Do not commit `.env` or share admin credentials. Test security, backups, privacy notice and terms before public use.
