// AI assistant: translation, payment-proof checks, quality-check photo comparison, Q&A.
// Uses Claude through the official Anthropic SDK. Turned off when no API key is configured.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5';
const enabled = Boolean(process.env.ANTHROPIC_API_KEY);
let client = null;
if (enabled) {
  const mod = require('@anthropic-ai/sdk');
  const Anthropic = mod.default || mod;
  client = new Anthropic();
}

const IMG_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };

// Turn a stored upload into a content block Claude can read (image or PDF). Returns null for video/HEIC.
function fileBlock(uploadDir, rel) {
  if (!rel) return null;
  const ext = path.extname(rel).toLowerCase();
  const full = path.join(uploadDir, rel);
  if (!fs.existsSync(full)) return null;
  const data = fs.readFileSync(full).toString('base64');
  if (IMG_MIME[ext]) return { type: 'image', source: { type: 'base64', media_type: IMG_MIME[ext], data } };
  if (ext === '.pdf') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } };
  return null;
}

async function call({ system, content, schema, effort = 'low', maxTokens = 4000 }) {
  const req = {
    model: MODEL,
    max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort, ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
    system,
    messages: [{ role: 'user', content }],
  };
  const res = await client.beta.messages.create(req);
  if (res.stop_reason === 'refusal') throw new Error('refused: ' + (res.stop_details && res.stop_details.category));
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return schema ? JSON.parse(text) : text.trim();
}

const SYSTEM = `You assist Dr. Mahmoud, an importer in Egypt, who buys products in China through a sourcing agent paid 5% commission on all purchases and shipping.
Dr. Mahmoud writes Egyptian Arabic. The agent writes English (sometimes Chinese).
Be factual. When you are unsure, say so plainly instead of guessing.`;

// ---- translation ----
const TRANSLATION_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: { arabic: { type: 'string' }, english: { type: 'string' } },
  required: ['arabic', 'english'],
};
async function translate(text) {
  return call({
    system: SYSTEM + '\nTranslate chat messages between the two people. Keep product names, numbers, prices, units, links and order numbers (#12) exactly. Return both an Arabic (Egyptian, simple) and an English version; if the input is already in one language, return it unchanged in that field.',
    content: [{ type: 'text', text }],
    schema: TRANSLATION_SCHEMA,
  });
}

// ---- payment / supplier proof check ----
const PROOF_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    document_kind: { type: 'string', enum: ['platform_order_page', 'payment_receipt', 'bank_transfer', 'supplier_shop_page', 'business_card', 'chat_screenshot', 'other', 'unreadable'] },
    platform: { type: 'string' },
    payee_or_store_name: { type: 'string' },
    payee_looks_like_person: { type: 'boolean' },
    amount_rmb: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    quantity: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    date: { type: 'string' },
    store_name_matches_supplier: { type: 'string', enum: ['yes', 'no', 'unclear'] },
    amount_matches_charge: { type: 'string', enum: ['yes', 'no', 'unclear'] },
    flags: { type: 'array', items: { type: 'string', enum: ['paid_to_person', 'amount_higher_than_charged', 'amount_lower_than_charged', 'name_mismatch', 'quantity_mismatch', 'unreadable', 'looks_edited'] } },
    summary_ar: { type: 'string' },
  },
  required: ['document_kind', 'platform', 'payee_or_store_name', 'payee_looks_like_person', 'amount_rmb', 'quantity', 'date', 'store_name_matches_supplier', 'amount_matches_charge', 'flags', 'summary_ar'],
};
async function checkProof(uploadDir, item, proof, supplier) {
  const block = fileBlock(uploadDir, proof.file);
  if (!block) return null;
  const charged = item.unit_price_rmb != null ? item.unit_price_rmb * (item.qty || 1) : null;
  const facts = `Order #${item.id}: "${item.title}", quantity ${item.qty || 1}.
Unit price the agent entered: ${item.unit_price_rmb ?? 'not entered'} RMB, so goods total charged: ${charged ?? 'unknown'} RMB.
Supplier the agent entered: ${supplier ? `${supplier.name} (${supplier.platform}) ${supplier.link || ''}` : 'not entered'}.
Payment method entered: ${item.payment_method || 'not entered'}.
The uploaded document type label is "${proof.type}".`;
  return call({
    system: SYSTEM + '\nYou check proofs the agent uploads (order pages, payment receipts, supplier cards). Read the image, extract the payee/store, amount and quantity, and compare them with the order facts. A small rounding difference (under 2%) counts as a match. Write summary_ar in short Egyptian Arabic for Dr. Mahmoud.',
    content: [block, { type: 'text', text: facts }],
    schema: PROOF_SCHEMA,
    effort: 'medium',
  });
}

// ---- quality check: compare original product photo with warehouse photo ----
const QC_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    same_product: { type: 'string', enum: ['yes', 'no', 'unclear'] },
    differences: { type: 'array', items: { type: 'string' } },
    visible_defects: { type: 'array', items: { type: 'string' } },
    verdict: { type: 'string', enum: ['looks_ok', 'check_with_agent', 'problem'] },
    summary_ar: { type: 'string' },
    question_for_agent_en: { type: 'string' },
  },
  required: ['same_product', 'differences', 'visible_defects', 'verdict', 'summary_ar', 'question_for_agent_en'],
};
async function compareQC(uploadDir, item, newFile) {
  const orig = fileBlock(uploadDir, item.image), now = fileBlock(uploadDir, newFile);
  if (!orig || !now) return null;
  return call({
    system: SYSTEM + '\nCompare the product Dr. Mahmoud requested (first image) with the photo taken at the agent\'s warehouse (second image). Check model, colour, size, material, packaging, and visible defects. Write summary_ar in short Egyptian Arabic. If something should be checked, write one polite English question for the agent; otherwise leave it empty.',
    content: [{ type: 'text', text: 'Requested product:' }, orig, { type: 'text', text: `Warehouse photo for order #${item.id} "${item.title}", quantity ${item.qty || 1}:` }, now],
    schema: QC_SCHEMA,
    effort: 'medium',
  });
}

// ---- Q&A over the current orders ----
async function answer(question, snapshot, lang) {
  return call({
    system: SYSTEM + `\nAnswer questions about the orders using only the data provided. Reply in ${lang === 'ar' ? 'short Egyptian Arabic' : 'short English'}. Refer to orders by number (#12).`,
    content: [{ type: 'text', text: `Current orders data (JSON):\n${JSON.stringify(snapshot)}\n\nQuestion: ${question}` }],
    effort: 'medium',
  });
}

module.exports = { enabled, MODEL, translate, checkProof, compareQC, answer };
