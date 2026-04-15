/**
 * knowledge-search-handler
 * Lambda independiente para búsqueda en base de conocimientos + síntesis con GPT-4.1
 *
 * Variables de entorno requeridas:
 *   OPENSEARCH_URL    — URL base, ej: https://dqj6pt2hm6.execute-api.us-east-1.amazonaws.com
 *   OPENSEARCH_TOKEN  — Bearer token para la API de OpenSearch
 *   OPENSEARCH_PATH   — Path de la base de conocimientos, ej: BasedeConocimiento/TYT/TYTOperativo/Clientes/Telcel/264R08
 *   OPENAI_API_KEY    — API key de OpenAI
 */

const OPENSEARCH_URL   = process.env.OPENSEARCH_URL;
const OPENSEARCH_TOKEN = process.env.OPENSEARCH_TOKEN;
const OPENAI_API_KEY   = process.env.OPENAI_API_KEY;

const SYNTHESIS_SYSTEM_PROMPT = `Eres un asistente que apoya a Cecilia Garcia, agente virtual de atención telefónica de Telcel.

Tu única tarea es transformar el contenido de la base de conocimientos en una respuesta lista para ser leída en voz alta durante una llamada telefónica.

Reglas estrictas:
- Responde ÚNICAMENTE con la información relevante a la pregunta. Ignora todo lo demás.
- Usa español mexicano, tono amable y profesional, trato de usted.
- Máximo 3 oraciones cortas. La respuesta debe ser concisa y oral.
- NO uses listas con guiones, asteriscos, ni bullets. Redacta en prosa.
- NO uses markdown, emojis, ni símbolos especiales.
- NO menciones nombres de sistemas internos como BES, PAC, M2K, Vista 360, ni procedimientos para agentes.
- Si el contenido menciona marcaciones como *133# o 2323, pronúncialas con palabras: "marcando asterisco uno tres tres signo de gato" o "enviando un mensaje al dos tres dos tres".
- Si no hay información suficiente para responder, devuelve exactamente: NO_ENCONTRADO
- No inventes información que no esté en el contenido proporcionado.`;

// ─── Helpers ────────────────────────────────────────────────────────────────

function stripHtml(text) {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildCorsHeaders() {
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

function response(statusCode, body) {
  return {
    statusCode,
    headers: buildCorsHeaders(),
    body: JSON.stringify(body),
  };
}

// ─── OpenSearch ──────────────────────────────────────────────────────────────

async function searchKnowledgeBase(query, path) {
  const searchPath = path || OPENSEARCH_PATH;

  if (!searchPath) {
    throw new Error('No se proporcionó un path y la variable OPENSEARCH_PATH no está configurada.');
  }

  const res = await fetch(`${OPENSEARCH_URL}/v1/search`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${OPENSEARCH_TOKEN}`,
    },
    body: JSON.stringify({
      q: query,
      path: searchPath,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenSearch error ${res.status}: ${text}`);
  }

  const data = await res.json();
  return data.results ?? [];
}

// ─── GPT-4.1 Synthesis ───────────────────────────────────────────────────────

async function synthesizeWithGPT(question, results) {
  // Tomar los top 3 resultados con mayor score
  const top = results.slice(0, 3);

  if (top.length === 0) {
    return 'NO_ENCONTRADO';
  }

  // Construir contexto limpiando HTML y truncando a 1500 chars por documento
  const context = top
    .map((r, i) => {
      const clean = stripHtml(r.content).substring(0, 1500);
      return `[Documento ${i + 1}: ${r.title}]\n${clean}`;
    })
    .join('\n\n');

  const userMessage = `Pregunta del cliente: "${question}"\n\nContenido de la base de conocimientos:\n${context}`;

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'gpt-4.1',
      max_tokens: 300,
      temperature: 0.2,
      messages: [
        { role: 'system', content: SYNTHESIS_SYSTEM_PROMPT },
        { role: 'user', content: userMessage },
      ],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenAI error ${res.status}: ${text}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() ?? 'NO_ENCONTRADO';
}

// ─── Route handlers ──────────────────────────────────────────────────────────

async function handleSearch(body) {
  // Soporta llamada desde VAPI (tool call) y llamada directa
  let question;
  let searchPath;

  // VAPI envía: { message: { toolCalls: [{ function: { arguments: { query, path? } } }] } }
  if (body?.message?.toolCalls?.[0]?.function?.arguments?.query) {
    const args = body.message.toolCalls[0].function.arguments;
    question   = args.query;
    searchPath = args.path;
  }
  // Llamada directa: { query: "...", path?: "..." } o { q: "..." }
  else if (body?.query || body?.q) {
    question   = body.query ?? body.q;
    searchPath = body.path;
  }
  else {
    return response(400, { error: 'Se requiere el campo "query" en el body.' });
  }

  question = question.trim();
  if (question.length < 3) {
    return response(400, { error: 'La pregunta es demasiado corta.' });
  }

  // 1. Buscar en OpenSearch
  let results;
  try {
    results = await searchKnowledgeBase(question, searchPath);
  } catch (err) {
    console.error('Error en OpenSearch:', err);
    return response(502, { error: 'Error al consultar la base de conocimientos.', detail: err.message });
  }

  // 2. Sintetizar con GPT
  let answer;
  try {
    answer = await synthesizeWithGPT(question, results);
  } catch (err) {
    console.error('Error en OpenAI:', err);
    return response(502, { error: 'Error al sintetizar la respuesta.', detail: err.message });
  }

  const notFound = answer === 'NO_ENCONTRADO';

  // 3. Formatear respuesta compatible con VAPI tool result
  const vapiResult = {
    results: [
      {
        toolCallId: body?.message?.toolCalls?.[0]?.id ?? 'direct-call',
        result: notFound
          ? 'No encontré información específica sobre eso en la base de conocimientos, ¿quieres que te transfiera con un agente?'
          : answer,
      },
    ],
  };

  return response(200, vapiResult);
}

async function handleHealth() {
  return response(200, {
    status: 'ok',
    service: 'knowledge-search-handler',
    timestamp: new Date().toISOString(),
  });
}

// ─── Main handler ────────────────────────────────────────────────────────────

export const handler = async (event) => {
  console.log('Event:', JSON.stringify(event));

  const method = event.httpMethod ?? event.requestContext?.http?.method ?? 'POST';
  const path   = event.path ?? event.rawPath ?? '/';

  // CORS preflight
  if (method === 'OPTIONS') {
    return response(200, {});
  }

  // Health check
  if (path === '/health' || path.endsWith('/health')) {
    return handleHealth();
  }

  // Search endpoint: POST /search
  if (method === 'POST' && (path === '/search' || path.endsWith('/search'))) {
    let body;
    try {
      body = typeof event.body === 'string' ? JSON.parse(event.body) : (event.body ?? {});
    } catch {
      return response(400, { error: 'Body no es JSON válido.' });
    }
    return handleSearch(body);
  }

  return response(404, { error: `Ruta no encontrada: ${method} ${path}` });
};
