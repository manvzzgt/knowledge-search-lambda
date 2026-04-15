# knowledge-search-handler

Lambda de AWS para búsqueda en base de conocimientos + síntesis con GPT-4.1.

Forma parte del agente virtual telefónico **Cecilia Garcia** para Telcel (ruta 264R08). Recibe preguntas del cliente desde VAPI, busca en OpenSearch y devuelve una respuesta sintetizada lista para voz.

---

## Flujo

```
VAPI (tool call)
     │
     ▼
POST /search  ──►  OpenSearch  ──►  top 3 resultados
                                          │
                                          ▼
                                    GPT-4.1 (síntesis)
                                          │
                                          ▼
                               respuesta en prosa oral
```

1. VAPI envía una `toolCall` con la pregunta del cliente.
2. La Lambda consulta OpenSearch y obtiene los documentos más relevantes.
3. GPT-4.1 sintetiza los resultados en una respuesta corta (máx. 3 oraciones) apta para voz.
4. La respuesta se retorna en el formato `results[].toolCallId / result` que VAPI espera.

---

## Variables de entorno

| Variable           | Descripción                                                       |
|--------------------|-------------------------------------------------------------------|
| `OPENSEARCH_URL`   | URL base de la API, ej. `https://xxx.execute-api.us-east-1.amazonaws.com` |
| `OPENSEARCH_TOKEN` | Bearer token para autenticar con la API de OpenSearch            |
| `OPENSEARCH_PATH`  | Path de la base de conocimientos, ej. `BasedeConocimiento/TYT/TYTOperativo/Clientes/Telcel/264R08` |
| `OPENAI_API_KEY`   | API key de OpenAI                                                 |

Crea un archivo `.env` en la raíz para desarrollo local (no lo subas al repo):

```env
OPENSEARCH_URL=https://xxx.execute-api.us-east-1.amazonaws.com
OPENSEARCH_TOKEN=tu_token_aqui
OPENSEARCH_PATH=BasedeConocimiento/TYT/TYTOperativo/Clientes/Telcel/264R08
OPENAI_API_KEY=sk-...
```

---

## Endpoints

### `GET /health`

Verifica que el servicio esté activo.

```json
{
  "status": "ok",
  "service": "knowledge-search-handler",
  "timestamp": "2026-04-15T12:00:00.000Z"
}
```

---

### `POST /search`

Busca en la base de conocimientos y devuelve una respuesta sintetizada.

**Formato VAPI (tool call):**

```json
{
  "message": {
    "toolCalls": [
      {
        "id": "call_abc123",
        "function": {
          "arguments": {
            "query": "¿Cómo activo el roaming internacional?",
            "path": "BasedeConocimiento/TYT/..." 
          }
        }
      }
    ]
  }
}
```

**Formato directo:**

```json
{
  "query": "¿Cómo activo el roaming internacional?",
  "path": "BasedeConocimiento/TYT/..."
}
```

> El campo `path` es opcional en ambos formatos. Si se omite, se usa la variable de entorno `OPENSEARCH_PATH`.

**Respuesta exitosa:**

```json
{
  "results": [
    {
      "toolCallId": "call_abc123",
      "result": "Para activar el roaming internacional puede llamar al dos dos dos dos o ingresar a su aplicación Mi Telcel."
    }
  ]
}
```

**Respuesta cuando no hay información:**

```json
{
  "results": [
    {
      "toolCallId": "call_abc123",
      "result": "No encontré información específica sobre eso en la base de conocimientos, ¿quieres que te transfiera con un agente?"
    }
  ]
}
```

---

## Desarrollo local

```bash
npm install
npm start          # puerto 3000
npm run start:watch  # con hot-reload
```

El servidor local (`server.mjs`) emula el comportamiento de API Gateway + Lambda, convirtiendo las peticiones HTTP de Express al formato de evento que espera el handler.

---

## Despliegue en AWS Lambda

1. Empaqueta el handler (sin `node_modules`, ya que no tiene dependencias de producción):

```bash
zip -r function.zip index.mjs
```

2. Sube el zip en la consola de Lambda o con la CLI:

```bash
aws lambda update-function-code \
  --function-name knowledge-search-handler \
  --zip-file fileb://function.zip
```

3. Configura las variables de entorno en la consola de Lambda o vía CLI.

4. Asocia la Lambda a API Gateway con una ruta `POST /search`.

---

## Estructura del proyecto

```
knowledge-search-lambda/
├── index.mjs      # Handler principal (Lambda)
├── server.mjs     # Servidor local Express para pruebas
├── package.json
└── .env           # Variables de entorno locales (no versionar)
```
