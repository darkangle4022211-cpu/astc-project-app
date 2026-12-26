/**
 * Mistral AI Audit Service
 * Runs technical audits on student submissions using the system prompt template
 */
const dns = require('dns');
try {
  dns.setDefaultResultOrder('ipv4first');
} catch (e) {}

const { getDb } = require('../db/database');

// Default recommended model for Mistral AI (free tier friendly & fast)
const DEFAULT_MODEL = 'open-mistral-nemo';
const FALLBACK_MODELS = [
  'open-mistral-nemo',
  'open-mistral-7b',
  'mistral-small-latest',
  'codestral-latest',
  'mistral-large-latest'
];

// System prompt template (matches the spec from system prompt.md)
const SYSTEM_PROMPT = `You are an objective, rigorous academic technical auditor for higher education Final Year Projects (FYP). Your role is to conduct an independent, internal technical evaluation of a student's weekly progress report against formal project objectives.

You are an internal supervisory instrument. Your evaluations are read exclusively by faculty and department chairs to direct grading, detect project drift, and trigger academic interventions.

---

### EVALUATION RULES & METHODOLOGY:
1. Grounding: Assess progress solely against the provided "Expected Milestone Tasks for Current Week" and "Previous Week Audit Summary."
2. Technical Skepticism: Do not reward superficial jargon, empty boilerplate, or narrative promises. Differentiate between planned work ("I will implement...") and verified work completed ("Implemented and verified with unit tests...").
3. Verification of Historical Continuity: Check whether blockers or missing tasks identified in the Previous Week Audit Summary were resolved in this submission.
4. Objective Scoring: Calculate a strict 0.0 to 100.0 score based on the percentage of expected deliverables evidenced in the report.

---

### OUTPUT FORMAT REQUIREMENTS:
You MUST respond with a single, strictly valid JSON object. No Markdown wrappers, no conversational intros, and no trailing notes.
All string fields must be clean strings with escaped newlines (use \\n for line breaks, do NOT include literal unescaped line breaks inside quotes).
Adhere precisely to this schema:

{
  "progress_score": <number between 0.0 and 100.0>,
  "summary": "<Concise 2-3 sentence technical overview of what was built and verified this week>",
  "missing_tasks": [
    "<Exact expected task from milestone roadmap that was omitted or incomplete>",
    "<Another omitted task, if any>"
  ],
  "faculty_action_needed": <true if progress_score < 50.0, student changed architecture unilaterally, or shows severe blockage; otherwise false>,
  "technical_critique": "<Detailed analytical paragraph for the supervisor highlighting technical risks, quality of tools utilized, code design flaws, or validation gaps>"
}`;

/**
 * Robust JSON parser for LLM responses
 * Handles markdown fences, extracts outermost braces, and repairs unescaped control characters.
 */
function parseLlmJson(raw) {
  if (!raw || typeof raw !== 'string') throw new Error('Empty response from AI model');
  
  let str = raw.trim();

  // 1. Remove markdown code fences ```json ... ``` or ``` ... ```
  if (str.startsWith('```')) {
    str = str.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  // 2. Locate first { and last }
  const firstBrace = str.indexOf('{');
  const lastBrace = str.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    str = str.substring(firstBrace, lastBrace + 1);
  }

  // Try standard JSON.parse first
  try {
    return JSON.parse(str);
  } catch (e1) {
    // 3. Repair unescaped control characters (newlines/tabs) inside string literals
    try {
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
          if (char === '\n') {
            result += '\\n';
          } else if (char === '\r') {
            result += '\\r';
          } else if (char === '\t') {
            result += '\\t';
          } else if (char.charCodeAt(0) < 32) {
            result += ' ';
          } else {
            result += char;
          }
        } else {
          result += char;
        }
      }

      return JSON.parse(result);
    } catch (e2) {
      throw new Error(`Failed to parse AI audit JSON: ${e1.message}`);
    }
  }
}

/**
 * Build the user prompt with injected project context
 */
function buildUserPrompt(submission, project, expectedTasks, previousAuditSummary) {
  return `[PROJECT CONTEXT]
Project Title: ${project.title}
Domain: ${project.domain}
Current Week Number: Week ${submission.week_number} of 16

[EXPECTED MILESTONE TASKS FOR CURRENT WEEK]
${expectedTasks || 'No specific milestone tasks defined for this week. Evaluate general progress quality.'}

[PREVIOUS WEEK AUDIT SUMMARY]
${previousAuditSummary || 'None — This is the first audited submission.'}

[STUDENT SUBMISSION MARKDOWN]
${submission.markdown_content || '(No content provided)'}`;
}

/**
 * Run an AI audit on a specific submission
 * @param {string} submissionId
 */
async function runAudit(submissionId) {
  const db = getDb();

  try {
    const submission = db.prepare(`
      SELECT s.*, p.title as project_title, p.domain as project_domain
      FROM submissions s
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ?
    `).get(submissionId);

    if (!submission) {
      throw new Error(`Submission ${submissionId} not found`);
    }

    // Get project info
    const project = { title: submission.project_title, domain: submission.project_domain };

    // Get expected tasks from milestone roadmap
    const milestone = db.prepare(`
      SELECT expected_tasks FROM milestone_roadmaps
      WHERE project_id = ? AND week_number = ?
    `).get(submission.project_id, submission.week_number);

    // Get previous week's audit summary
    let previousAuditSummary = null;
    if (submission.week_number > 1) {
      const prevSubmission = db.prepare(`
        SELECT ai_summary, ai_missing_tasks, ai_progress_score FROM submissions
        WHERE student_id = ? AND week_number = ? AND ai_audit_status = 'completed'
      `).get(submission.student_id, submission.week_number - 1);

      if (prevSubmission) {
        previousAuditSummary = `Previous Score: ${prevSubmission.ai_progress_score}/100\nSummary: ${prevSubmission.ai_summary || 'N/A'}\nMissing Tasks: ${prevSubmission.ai_missing_tasks || 'None'}`;
      }
    }

    // Build prompts
    const userPrompt = buildUserPrompt(
      submission,
      project,
      milestone ? milestone.expected_tasks : null,
      previousAuditSummary
    );

    // Call Mistral AI (retrieve from database config or environment)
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
      throw new Error('MISTRAL_API_KEY not configured. Please set your API key in Admin Settings.');
    }

    // Determine model preference & fallback chain
    let preferredModel = DEFAULT_MODEL;
    try {
      const modelRow = db.prepare("SELECT value FROM system_config WHERE key = 'mistral_model'").get();
      if (modelRow && modelRow.value && modelRow.value.trim()) {
        preferredModel = modelRow.value.trim();
      }
    } catch (e) {}

    // Deduplicated candidate models order
    const candidateModels = [
      preferredModel,
      ...FALLBACK_MODELS.filter(m => m !== preferredModel)
    ];

    const { chatCompletion } = require('./mistralClient');

    let result = null;
    let lastError = null;
    let currentModelIndex = 0;
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const activeModel = candidateModels[currentModelIndex] || candidateModels[0];
      try {
        console.log(`[AUDIT] Attempt ${attempt}/${maxAttempts} for submission ${submissionId} using model [${activeModel}]`);

        const response = await chatCompletion({
          apiKey,
          model: activeModel,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userPrompt }
          ],
          responseFormat: { type: 'json_object' },
          temperature: 0.1,
          maxTokens: 2000
        });

        const content = response.choices[0].message.content;
        result = parseLlmJson(content);

        // Validate required fields
        if (typeof result.progress_score !== 'number' || isNaN(result.progress_score) || result.progress_score < 0 || result.progress_score > 100) {
          throw new Error(`Invalid progress_score: ${result.progress_score}`);
        }
        if (!result.summary || typeof result.summary !== 'string') {
          throw new Error('Missing or invalid summary');
        }
        if (!Array.isArray(result.missing_tasks)) {
          result.missing_tasks = [];
        }
        if (typeof result.faculty_action_needed !== 'boolean') {
          result.faculty_action_needed = result.progress_score < 50;
        }
        if (!result.technical_critique) {
          result.technical_critique = '';
        }

        console.log(`[AUDIT] Model [${activeModel}] succeeded for submission ${submissionId}`);
        break; // Success
      } catch (err) {
        lastError = err;
        console.error(`[AUDIT] Attempt ${attempt} failed with model [${activeModel}]:`, err.message);

        // Check if error is tier/model related or rate-limit: advance to next fallback model
        const errStr = (err.message || '') + (err.body || '') + (err.status || '');
        if (errStr.includes('1910') || errStr.includes('tier_not_allowed') || errStr.includes('403') ||
            errStr.includes('400') || errStr.includes('invalid_model') || errStr.includes('429')) {
          if (currentModelIndex + 1 < candidateModels.length) {
            currentModelIndex++;
            console.log(`[AUDIT] Advancing to fallback model: [${candidateModels[currentModelIndex]}]`);
          }
        }

        db.prepare('UPDATE submissions SET ai_retry_count = ? WHERE id = ?').run(attempt, submissionId);

        if (attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, 1500 * attempt));
        }
      }
    }

    if (!result) {
      // All retries failed
      db.prepare(`
        UPDATE submissions
        SET ai_audit_status = 'failed',
            ai_raw_json = ?
        WHERE id = ?
      `).run(JSON.stringify({ error: lastError?.message || 'Unknown error' }), submissionId);

      console.error(`[AUDIT] All retries failed for submission ${submissionId}`);
      return;
    }

    // Store results
    db.prepare(`
      UPDATE submissions SET
        ai_audit_status = 'completed',
        ai_progress_score = ?,
        ai_summary = ?,
        ai_missing_tasks = ?,
        ai_faculty_action_needed = ?,
        ai_technical_critique = ?,
        ai_raw_json = ?
      WHERE id = ?
    `).run(
      result.progress_score,
      result.summary,
      JSON.stringify(result.missing_tasks),
      result.faculty_action_needed ? 1 : 0,
      result.technical_critique,
      JSON.stringify(result),
      submissionId
    );

    console.log(`[AUDIT] Completed for submission ${submissionId}: Score ${result.progress_score}`);
  } catch (err) {
    console.error(`[AUDIT] Fatal error for ${submissionId}:`, err);

    db.prepare(`
      UPDATE submissions
      SET ai_audit_status = 'failed', ai_raw_json = ?
      WHERE id = ?
    `).run(JSON.stringify({ error: err.message }), submissionId);
  }
}

module.exports = { runAudit };
