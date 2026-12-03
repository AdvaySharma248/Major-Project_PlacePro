const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const jwt = require("jsonwebtoken");
const { pool } = require("../src/config/db");

test("company configuration and matching stay inside the trainer assignment scope", async () => {
  const client = await pool.connect();
  const originalQuery = pool.query;
  const originalConnect = pool.connect;
  const schema = `company_scope_test_${process.pid}_${Date.now()}`;
  let server;
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    const baseSchema = fs.readFileSync(path.join(__dirname, "../sql/schema.updated.sql"), "utf8").split("-- Migrate legacy enum-backed skills")[0];
    await client.query(baseSchema);
    await client.query(fs.readFileSync(path.join(__dirname, "../sql/migrations/20261119_company_eligible_batches.sql"), "utf8"));
    pool.query = (...args) => client.query(...args);
    pool.connect = async () => ({ query: (...args) => client.query(...args), release() {} });

    await client.query(`INSERT INTO users (user_id,email,password_hash,full_name,role) VALUES
      (1,'admin@test.invalid','unused','Admin','ADMIN'),(2,'trainer1@test.invalid','unused','Trainer One','TRAINER'),
      (3,'student@test.invalid','unused','Student','STUDENT'),(4,'trainer2@test.invalid','unused','Trainer Two','TRAINER')`);
    await client.query(`INSERT INTO academic_batches (academic_batch_id,name,department,academic_years,trainer_ids) VALUES
      (1,'Assigned One','CSE','2024-2028','["2"]'),(2,'Assigned Two','CSE','2024-2028','["4"]')`);
    await client.query(`INSERT INTO students (student_id,roll_no,full_name,email,academic_batch_id,batch,cgpa)
      VALUES (1,'R1','Scoped Student','student@test.invalid',1,'Assigned One',8.5)`);
    await client.query(`INSERT INTO skill_taxonomy (skill_id,skill_code,skill_name,domain_id)
      SELECT 1,'dsa','DSA',MIN(domain_id) FROM evaluation_domains`);
    await client.query(`INSERT INTO import_batches (batch_id,event_type,event_title,original_filename,import_status)
      VALUES (1,'EXAM','Test','test.csv','CONFIRMED')`);
    await client.query(`INSERT INTO evaluation_records (record_id,batch_id,student_id) VALUES (1,1,1)`);
    await client.query(`INSERT INTO skill_ratings (student_id,skill_id,score_percentage,source_type,source_id)
      VALUES (1,1,85,'EXAM',1)`);

    const express = require("express");
    const app = express();
    app.use(express.json());
    app.use("/api/v1", require("../src/services/companies/routes/companies.routes"));
    app.use(require("../src/middleware/error.middleware").errorHandler);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const request = async (url, userId, method = "GET", body) => {
      const token = jwt.sign({ userId, authVersion: 0 }, process.env.JWT_SECRET || "placepro-dev-secret");
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1${url}`, {
        method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    };
    const profile = { name: "Scoped Company", role: "Engineer", industry: "IT", minCgpa: 7,
      eligibleBatchIds: ["1"], criteria: [{ skillId: "dsa", minCutoff: 60, weightage: 1, mandatory: true }] };

    const created = await request("/companies", 2, "POST", profile);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.id;
    assert.equal((await request("/companies", 2)).body.total, 1);
    assert.equal((await request("/companies", 4)).body.total, 0);
    assert.equal((await request(`/companies/${id}`, 4, "PATCH", { name: "Denied" })).status, 404);
    assert.equal((await request("/companies", 2, "POST", { ...profile, eligibleBatchIds: ["2"] })).status, 400);
    assert.equal((await request("/companies", 3)).status, 403);
    assert.equal((await request("/companies", 1)).status, 401);

    const matches = await request(`/companies/${id}/matches`, 2, "POST", {});
    assert.equal(matches.status, 200, JSON.stringify(matches.body));
    assert.equal(matches.body.total, 1);
    assert.equal(matches.body.items[0].student.id, "1");
    assert.equal(matches.body.items[0].eligible, true);
  } finally {
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    pool.query = originalQuery;
    pool.connect = originalConnect;
    await client.query("RESET search_path");
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    client.release();
  }
});
