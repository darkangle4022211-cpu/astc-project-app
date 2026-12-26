/**
 * Mistral AI Plan Service
 * Converts 4-month FYP project outlines into rigorous 16-week implementation roadmaps.
 */
const dns = require('dns');
try {
  dns.setDefaultResultOrder('ipv4first');
} catch (e) {}

const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../db/database');

const DEFAULT_MODEL = 'open-mistral-nemo';
const FALLBACK_MODELS = [
  'open-mistral-nemo',
  'open-mistral-7b',
  'mistral-small-latest'
];

/**
 * Robust JSON parser for LLM responses
 * Strips markdown code fences, extracts outermost braces, and repairs unescaped control characters.
 */
function parseLlmJson(raw) {
  if (!raw || typeof raw !== 'string') throw new Error('Empty response from AI model');

  let str = raw.trim();

  // Strip markdown code blocks
  if (str.startsWith('```')) {
    str = str.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  // Find outermost curly braces
  const firstBrace = str.indexOf('{');
  const lastBrace = str.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    str = str.substring(firstBrace, lastBrace + 1);
  }

  try {
    return JSON.parse(str);
  } catch (e1) {
    // Repair unescaped control characters inside JSON strings
    let inString = false;
    let escaped = false;
    let result = '';

    for (let i = 0; i < str.length; i++) {
      const char = str[i];
      if (escaped) {
        result += char;
        escaped = false;
        continue;
      }
      if (char === '\\') {
        result += char;
        escaped = true;
        continue;
      }
      if (char === '"') {
        inString = !inString;
        result += char;
        continue;
      }
      if (inString) {
        if (char === '\n') result += '\\n';
        else if (char === '\r') result += '\\r';
        else if (char === '\t') result += '\\t';
        else if (char.charCodeAt(0) < 32) result += ' ';
        else result += char;
      } else {
        result += char;
      }
    }

    try {
      return JSON.parse(result);
    } catch (e2) {
      throw new Error(`Failed to parse AI plan JSON: ${e1.message}`);
    }
  }
}

/**
 * Generate an exhaustive, concrete 16-week milestone roadmap for a project using Mistral AI
 * @param {string} projectId
 * @returns {Promise<{ weeks: Array, source: string }>}
 */
async function explainAndGenerate16WeekPlan(projectId) {
  const db = getDb();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);

  if (!project) {
    throw new Error(`Project ${projectId} not found`);
  }

  // Resolve API Key from system_config or process.env
  let apiKey = null;
  try {
    const configRow = db.prepare("SELECT value FROM system_config WHERE key = 'mistral_api_key'").get();
    if (configRow && configRow.value && configRow.value.trim() && configRow.value !== 'your-mistral-api-key-here') {
      apiKey = configRow.value.trim();
    }
  } catch (e) {}

  if (!apiKey && process.env.MISTRAL_API_KEY && process.env.MISTRAL_API_KEY !== 'your-mistral-api-key-here') {
    apiKey = process.env.MISTRAL_API_KEY.trim();
  }

  if (!apiKey) {
    throw new Error('MISTRAL_API_KEY not configured. Please set your API key in Admin Settings or .env file.');
  }

  // Resolve Model
  let preferredModel = DEFAULT_MODEL;
  try {
    const modelRow = db.prepare("SELECT value FROM system_config WHERE key = 'mistral_model'").get();
    if (modelRow && modelRow.value && modelRow.value.trim()) {
      preferredModel = modelRow.value.trim();
    }
  } catch (e) {}

  const candidateModels = [
    preferredModel,
    ...FALLBACK_MODELS.filter(m => m !== preferredModel)
  ];

  const systemPrompt = `You are a Senior Software Engineering Capstone Advisor and Academic Project Architect.
Your task is to take a Final Year Project (FYP) that has a 4-month high-level roadmap and explain it as an exhaustive, concrete 16-Week Implementation Plan (Week 1 to Week 16) for an undergraduate BS Software Engineering student.

Guidelines:
1. Provide exactly 16 weeks (week_number 1 to 16).
2. Month 1 corresponds to Weeks 1-4: Project inception, toolchain setup, architecture diagrams, core database schemas, and initial baseline module.
3. Month 2 corresponds to Weeks 5-8: Core backend services, API endpoints, business logic, and primary integrations. Week 8 MUST be the Midterm Evaluation & Working Prototype Gate.
4. Month 3 corresponds to Weeks 9-12: Frontend dashboard, state management, complex features, security hardening, and error telemetry.
5. Month 4 corresponds to Weeks 13-16: Automated testing, CI/CD pipeline, cloud deployment, IEEE capstone documentation. Week 16 MUST be the Final Viva Defense & Production Deployment.
6. Each week MUST contain a concise "title" and a 2-3 sentence "expected_tasks" explanation stating concrete technical deliverables tailored specifically to the project's tech stack and domain.

You MUST respond strictly with a valid JSON object adhering to this schema:
{
  "weeks": [
    {
      "week_number": 1,
      "title": "<Concise milestone title for week 1>",
      "expected_tasks": "<2-3 sentence concrete technical deliverable specification>"
    },
    ...
    {
      "week_number": 16,
      "title": "<Concise milestone title for week 16>",
      "expected_tasks": "<2-3 sentence concrete technical deliverable specification>"
    }
  ]
}`;

  const userPrompt = `[PROJECT DETAILS]
Project Title: ${project.title}
Domain: ${project.domain}
Full Specification:
${project.description}

Please convert and explain the 4-month outline above into the complete 16-week milestone plan for this project.`;

  const { chatCompletion } = require('./mistralClient');

  let parsedWeeks = null;
  let lastError = null;

  for (const model of candidateModels) {
    try {
      console.log(`[MISTRAL-PLAN] Calling Mistral model ${model} for project: ${project.title}...`);

      const response = await chatCompletion({
        apiKey,
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        responseFormat: { type: 'json_object' },
        temperature: 0.1,
        maxTokens: 4000
      });

      const rawContent = response.choices[0].message.content;
      const parsed = parseLlmJson(rawContent);

      if (parsed && Array.isArray(parsed.weeks) && parsed.weeks.length >= 12) {
        parsedWeeks = parsed.weeks;
        console.log(`[MISTRAL-PLAN] Successfully generated ${parsedWeeks.length} weeks with model ${model}`);
        break;
      } else {
        throw new Error(`Invalid plan format or incomplete weeks count: ${parsed ? (parsed.weeks ? parsed.weeks.length : 'no weeks') : 'null'}`);
      }
    } catch (err) {
      console.warn(`[MISTRAL-PLAN] Model ${model} attempt failed:`, err.message);
      lastError = err;
    }
  }

  if (!parsedWeeks) {
    throw new Error(`Mistral AI plan generation failed: ${lastError ? lastError.message : 'Unknown error'}`);
  }

  // Normalize weeks array to exactly 16 weeks
  const normalizedWeeks = [];
  for (let w = 1; w <= 16; w++) {
    const existing = parsedWeeks.find(item => item.week_number === w);
    if (existing) {
      const taskText = existing.title && !existing.expected_tasks.toLowerCase().includes(existing.title.toLowerCase())
        ? `${existing.title} — ${existing.expected_tasks}`
        : existing.expected_tasks;

      normalizedWeeks.push({
        week_number: w,
        expected_tasks: taskText
      });
    } else {
      normalizedWeeks.push({
        week_number: w,
        expected_tasks: `Week ${w} Milestone Tasks — Continuous feature development and component verification.`
      });
    }
  }

  // Persist the 16 weeks in milestone_roadmaps
  const updateDbTx = db.transaction(() => {
    db.prepare('DELETE FROM milestone_roadmaps WHERE project_id = ?').run(projectId);

    const insertStmt = db.prepare(`
      INSERT INTO milestone_roadmaps (id, project_id, week_number, expected_tasks)
      VALUES (?, ?, ?, ?)
    `);

    for (const nw of normalizedWeeks) {
      insertStmt.run(uuidv4(), projectId, nw.week_number, nw.expected_tasks);
    }
  });

  updateDbTx();

  console.log(`[MISTRAL-PLAN] Saved 16 weeks to milestone_roadmaps for project ${projectId}`);
  return { weeks: normalizedWeeks, source: 'mistral_ai' };
}

module.exports = { explainAndGenerate16WeekPlan };
