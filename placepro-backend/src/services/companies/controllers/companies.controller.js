const { Router } = require("express");
const { pool, withTransaction } = require("../../../config/db");
const { matchingStudents, validateCriteria, validateBatchIds, companySelect, companyResponse } = require("../company-eligibility");
const { requireAuth, requireRole } = require("../../../middleware/auth.middleware");

const { evaluateMatches } = require("../company-matching");
const { matchVersion, exportShortlist } = require("../shortlist-export");

const router = Router();
const trainerCompanyScope = (alias, parameter) => `EXISTS (
  SELECT 1 FROM company_eligible_batches scope_ceb JOIN academic_batches scope_ab ON scope_ab.academic_batch_id=scope_ceb.batch_id
  WHERE scope_ceb.company_id=${alias}.role_id AND EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(scope_ab.trainer_ids)='array' THEN scope_ab.trainer_ids ELSE '[]'::jsonb END) trainer_id
    WHERE trainer_id=$${parameter}
  )
) AND NOT EXISTS (
  SELECT 1 FROM company_eligible_batches denied_ceb JOIN academic_batches denied_ab ON denied_ab.academic_batch_id=denied_ceb.batch_id
  WHERE denied_ceb.company_id=${alias}.role_id AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(denied_ab.trainer_ids)='array' THEN denied_ab.trainer_ids ELSE '[]'::jsonb END) trainer_id
    WHERE trainer_id=$${parameter}
  )
)`;

router.get("/companies", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const { q = "", page = "1", pageSize = "10" } = req.query;
    const p = Math.max(1, parseInt(page, 10));
    const ps = Math.max(1, parseInt(pageSize, 10));
    const { rows } = await pool.query(
      `SELECT c.*, batches.eligible_batches,
       COUNT(*) OVER() AS total_count
       ${companySelect}
       WHERE (company_name ILIKE $1 OR role_title ILIKE $1) AND ${trainerCompanyScope("c", 4)}
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [`%${q}%`, ps, (p - 1) * ps, String(req.user.id)]
    );

    res.json({
      items: rows.map(companyResponse),
      page: p,
      pageSize: ps,
      total: rows.length ? Number(rows[0].total_count) : 0,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/companies", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try { res.status(201).json(await saveCompany(req)); }
  catch (err) { next(err); }
});

router.get("/companies/:companyId", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT c.*, batches.eligible_batches ${companySelect} WHERE role_id=$1 AND ${trainerCompanyScope("c", 2)}`, [req.params.companyId, String(req.user.id)]);
    if (!rows.length) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Company not found" } });
    }
    res.json(companyResponse(rows[0]));
  } catch (err) {
    next(err);
  }
});

router.patch("/companies/:companyId", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try { res.json(await saveCompany(req, req.params.companyId)); }
  catch (err) { next(err); }
});

async function saveCompany(req, id) {
  return withTransaction(async (client) => {
    let existing;
    if (id) {
      const locked = await client.query(`SELECT * FROM company_roles c WHERE role_id=$1 AND ${trainerCompanyScope("c", 2)} FOR UPDATE`, [id, String(req.user.id)]);
      if (!locked.rows.length) { const error = new Error("Company not found"); error.statusCode = 404; throw error; }
      const read = await client.query(`SELECT c.*, batches.eligible_batches ${companySelect} WHERE role_id = $1`, [id]);
      existing = companyResponse(read.rows[0]);
    }
    const data = { industry: "IT Services", minCgpa: 6, criteria: [], ...existing, ...req.body };
    const fail = message => { const error = new Error(message); error.statusCode = 400; throw error; };
    if (typeof data.name !== "string" || !data.name.trim() || data.name.trim().length > 100) fail("Company name must contain 1 to 100 characters");
    if (typeof data.role !== "string" || !data.role.trim() || data.role.trim().length > 100) fail("Role must contain 1 to 100 characters");
    if (typeof data.industry !== "string" || data.industry.length > 100) fail("Industry must be at most 100 characters");
    await validateCriteria(client, data.minCgpa, data.criteria);
    const batchIds = await validateBatchIds(client, data.eligibleBatchIds, req.user.id);
    const values = [data.name.trim(), data.role.trim(), data.industry.trim(), data.minCgpa, JSON.stringify(data.criteria)];
    const saved = id
      ? await client.query(`UPDATE company_roles SET company_name=$1, role_title=$2, industry=$3, min_cgpa=$4, criteria_json=$5 WHERE role_id=$6 RETURNING role_id`, [...values, id])
      : await client.query(`INSERT INTO company_roles (company_name,role_title,industry,min_cgpa,criteria_json) VALUES ($1,$2,$3,$4,$5) RETURNING role_id`, values);
    const companyId = saved.rows[0].role_id;
    await client.query(`DELETE FROM company_eligible_batches WHERE company_id=$1`, [companyId]);
    await client.query(`INSERT INTO company_eligible_batches (company_id,batch_id) SELECT $1, unnest($2::bigint[])`, [companyId, batchIds]);
    await client.query(`INSERT INTO audit_logs (actor_id,actor_name,module,action,status) VALUES ($1,$2,'Companies',$3,'success')`,
      [req.user.id, req.user.name, `${id ? "Updated" : "Created"} company ${data.name} (${data.role})`]);
    const result = await client.query(`SELECT c.*, batches.eligible_batches ${companySelect} WHERE role_id=$1`, [companyId]);
    return companyResponse(result.rows[0]);
  });
}

router.post("/companies/:companyId/matches", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const { criteriaOverride, filters = {}, page = 1, pageSize = 10 } = req.body;
    const compRes = await pool.query(`SELECT c.*, batches.eligible_batches ${companySelect} WHERE role_id=$1 AND ${trainerCompanyScope("c", 2)}`, [
      req.params.companyId, String(req.user.id),
    ]);
    if (!compRes.rows.length) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Company not found" } });
    }
    const comp = compRes.rows[0];
    const minCgpa = criteriaOverride?.minCgpa ?? Number(comp.min_cgpa);
    const criteria = criteriaOverride?.criteria ?? comp.criteria_json ?? [];
    await validateCriteria(pool, minCgpa, criteria);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 1000) {
      return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid matching pagination" } });
    }
    const profile = companyResponse(comp);
    const allStudents = await matchingStudents(pool, profile.eligibleBatchIds);

    let evaluated = evaluateMatches(allStudents, minCgpa, criteria);
    const matchingVersion = matchVersion(profile, minCgpa, criteria, evaluated);

    if (filters.prStatus) {
      evaluated = evaluated.filter((e) => e.student.prStatus === filters.prStatus);
    }
    if (filters.eligibility === "eligible") {
      evaluated = evaluated.filter((e) => e.eligible);
    } else if (filters.eligibility === "ineligible") {
      evaluated = evaluated.filter((e) => !e.eligible);
    }
    if (filters.q) {
      const qLower = String(filters.q).toLowerCase();
      evaluated = evaluated.filter(
        (e) =>
          e.student.name.toLowerCase().includes(qLower) ||
          e.student.rollNumber.toLowerCase().includes(qLower)
      );
    }

    evaluated.sort((a, b) => b.compatibility - a.compatibility || a.student.name.localeCompare(b.student.name) || a.student.id.localeCompare(b.student.id, undefined, { numeric: true }));
    const start = (page - 1) * pageSize;
    res.json({
      items: evaluated.slice(start, start + pageSize),
      page,
      pageSize,
      total: evaluated.length,
      matchingVersion,
      company: profile,
      requiresBatchConfiguration: profile.eligibleBatchIds.length === 0,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/companies/:companyId/shortlist-export", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const result = await withTransaction(async client => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      return exportShortlist(client, req.params.companyId, req.body, req.user.id);
    });
    res.set("Cache-Control", "no-store").json(result);
  } catch (error) { next(error); }
});

module.exports = router;
