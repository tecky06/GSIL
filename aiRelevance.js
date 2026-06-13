const sourceBaseConfidence = {
  High: 82,
  Medium: 62,
  Low: 34
};

const dimensionKeywords = [
  { dimension: "P", words: ["sla", "incident", "delivery", "milestone", "csat", "attrition", "performance"] },
  { dimension: "R", words: ["audit", "compliance", "risk", "debt", "contract", "financial review", "concentration"] },
  { dimension: "I", words: ["api", "integration", "connector", "uptime", "compatibility", "stack", "certification"] },
  { dimension: "S", words: ["invoice", "purchase order", "savings", "margin", "revenue", "cost", "value"] },
  { dimension: "M", words: ["market", "capability", "stakeholder", "strategic", "ecosystem", "specialist"] }
];

export function classifySignal(rawSignal, source) {
  const text = `${rawSignal.title || ""} ${rawSignal.summary || ""}`.toLowerCase();
  const sentiment = negativeText(text) ? "Negative" : "Positive";
  const dimension = detectDimension(text) || rawSignal.dimension || "P";
  const sourceConfidence = source?.confidence || rawSignal.sourceConfidence || "Medium";
  const relevanceScore = Math.max(5, Math.min(98, sourceBaseConfidence[sourceConfidence] + keywordBoost(text) + sentimentBoost(text)));
  const impact = Math.max(1, Math.min(10, Math.round(relevanceScore / 12)));
  return {
    ...rawSignal,
    confidence: relevanceScore,
    sentiment,
    dimension,
    impact,
    type: rawSignal.type || inferType(dimension),
    status: "pending",
    createdAt: new Date().toISOString(),
    aiProvider: "rules",
    aiExplanation: `Rules engine mapped signal to ${dimension} from source confidence ${sourceConfidence}.`
  };
}

function detectDimension(text) {
  return dimensionKeywords.find((item) => item.words.some((word) => text.includes(word)))?.dimension;
}

function inferType(dimension) {
  return {
    P: "Operational",
    R: "Risk",
    I: "Operational",
    S: "Financial",
    M: "Strategic"
  }[dimension] || "Operational";
}

function negativeText(text) {
  return /breach|risk|delay|audit|debt|attrition|incident|failure|non-compliance|rumor|restructuring|variance/.test(text);
}

function keywordBoost(text) {
  let boost = 0;
  for (const item of dimensionKeywords) {
    if (item.words.some((word) => text.includes(word))) boost += 6;
  }
  return Math.min(boost, 12);
}

function sentimentBoost(text) {
  if (/unverified|rumor|low-confidence/.test(text)) return -18;
  if (/certification|improved|growth|renewed|savings|uptime/.test(text)) return 6;
  return 0;
}
