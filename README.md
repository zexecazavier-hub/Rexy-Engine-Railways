# REXY WhatsApp Engine

Persistent Node.js/Baileys service for the REXY owner WhatsApp connection.

## Railway settings
- Builder: Dockerfile
- Healthcheck: `/health`
- Persistent volume mount: `/data`
- Variables: `PORT=3000`, `AUTH_DIR=/data/auth`, `ENGINE_KEY=<private random secret>`

## Private API
All `/api/*` endpoints require `Authorization: Bearer <ENGINE_KEY>`.
- `GET /health` public health check
- `GET /api/status`
- `POST /api/pairing-code` JSON `{ "phone": "628xxxxxxxxxx" }`
- `POST /api/logout`

Never expose ENGINE_KEY to a browser or Telegram Mini App. Call this API only from a trusted server-side Worker after checking the owner Telegram ID. Use only a WhatsApp account you own or are authorized to connect. WhatsApp may restrict unofficial clients; this project does not guarantee account availability.
