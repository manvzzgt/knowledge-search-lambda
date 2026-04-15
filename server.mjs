/**
 * Servidor local para probar knowledge-search-handler
 * Simula el comportamiento de API Gateway + Lambda
 *
 * Uso:
 *   npm install
 *   node server.mjs
 */

import express from 'express';
import { handler } from './index.mjs';

const app = express();
app.use(express.json());

const PORT = 3000;

// Convierte un request de Express al formato de evento que Lambda espera
function toApiGatewayEvent(req) {
  return {
    httpMethod: req.method,
    path: req.path,
    rawPath: req.path,
    headers: req.headers,
    body: JSON.stringify(req.body),
    queryStringParameters: req.query,
    requestContext: {
      http: { method: req.method },
    },
  };
}

// Proxy genérico: todas las rutas pasan por el handler de Lambda
app.all('*', async (req, res) => {
  console.log(`\n→ ${req.method} ${req.path}`);
  if (req.method === 'POST') {
    console.log('Body:', JSON.stringify(req.body, null, 2));
  }

  try {
    const event = toApiGatewayEvent(req);
    const result = await handler(event);

    console.log(`← ${result.statusCode}`);
    console.log('Response:', JSON.stringify(JSON.parse(result.body), null, 2));

    res.status(result.statusCode)
       .set(result.headers ?? {})
       .json(JSON.parse(result.body));

  } catch (err) {
    console.error('Error inesperado:', err);
    res.status(500).json({ error: 'Error interno del servidor', detail: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n✅ Servidor corriendo en http://localhost:${PORT}`);
  console.log(`   GET  http://localhost:${PORT}/health`);
  console.log(`   POST http://localhost:${PORT}/search\n`);
});
