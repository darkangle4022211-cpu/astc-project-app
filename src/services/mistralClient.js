/**
 * Resilient Mistral AI Client
 * Provides robust chat completions with automatic fallback to IPv4 HTTPS requests.
 * Completely immune to Windows Node.js undici IPv6 connection timeouts.
 */
const https = require('https');
const dns = require('dns');

try {
  dns.setDefaultResultOrder('ipv4first');
} catch (e) {}

// IPv4 agent for bulletproof networking
const ipv4Agent = new https.Agent({
  keepAlive: true,
  family: 4,
  timeout: 35000
});

/**
 * Execute chat completion via Node https module forcing IPv4
 */
function callMistralViaHttps(apiKey, payload) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(payload);

    const req = https.request({
      hostname: 'api.mistral.ai',
      port: 443,
      path: '/v1/chat/completions',
      method: 'POST',
      agent: ipv4Agent,
      family: 4,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(postData),
        'Accept': 'application/json'
      },
      timeout: 35000
    }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(json);
          } else {
            const errMsg = json.message || json.error || `Mistral API HTTP ${res.statusCode}`;
            const err = new Error(errMsg);
            err.statusCode = res.statusCode;
            err.body = json;
            reject(err);
          }
        } catch (parseErr) {
          reject(new Error(`Failed to parse Mistral API response (HTTP ${res.statusCode}): ${data.slice(0, 200)}`));
        }
      });
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Mistral API request timed out after 35s'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.write(postData);
    req.end();
  });
}

/**
 * Robust chat completion function
 * Tries global fetch, with automatic fallback to native IPv4 HTTPS.
 */
async function chatCompletion({ apiKey, model, messages, responseFormat, temperature = 0.1, maxTokens = 2500 }) {
  if (!apiKey) {
    throw new Error('MISTRAL_API_KEY is missing');
  }

  const payload = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens
  };

  if (responseFormat) {
    payload.response_format = responseFormat;
  }

  // 1. Try global fetch first (with timeout)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    const res = await fetch('https://api.mistral.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Accept': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    const json = await res.json();
    if (res.ok) {
      return json;
    }

    // If HTTP error, check status
    const errMsg = json.message || json.error || `Mistral API error (${res.status})`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  } catch (fetchErr) {
    // If fetch failed due to network / IPv6 / timeout, fall back to native HTTPS IPv4
    console.warn(`[MISTRAL-CLIENT] Fetch failed (${fetchErr.message}), falling back to direct IPv4 HTTPS...`);
    return await callMistralViaHttps(apiKey, payload);
  }
}

module.exports = {
  chatCompletion
};
