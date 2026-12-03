function trainerAssignmentSql(batchAlias, parameter) {
  return `EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(${batchAlias}.trainer_ids)='array' THEN ${batchAlias}.trainer_ids ELSE '[]'::jsonb END
    ) trainer_id WHERE trainer_id=$${parameter}
  )`;
}

function trainerIds(value) {
  return Array.isArray(value) ? value.map(String) : [];
}

function normalizeBatchIdentity(value) {
  const text = String(value || "").normalize("NFKC").toLowerCase();
  const years = text.match(/(?:19|20)\d{2}\D+(\d{2,4})/);
  if (!years) return text.replace(/[^a-z0-9]/g, "");
  const start = Number(text.match(/(?:19|20)\d{2}/)?.[0]);
  const rawEnd = Number(years[1]);
  const end = years[1].length === 2 ? Math.floor(start / 100) * 100 + rawEnd : rawEnd;
  const qualifier = text.replace(/(?:19|20)\d{2}\D+\d{2,4}/, "").replace(/[^a-z0-9]/g, "");
  return `${start}-${end}-${qualifier}`;
}

module.exports = { normalizeBatchIdentity, trainerAssignmentSql, trainerIds };
