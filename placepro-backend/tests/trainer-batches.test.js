const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const jwt = require("jsonwebtoken");
const { pool } = require("../src/config/db");
const { normalizeBatchIdentity } = require("../src/utils/trainer-batch-access");

test("batch identity normalization expands short ending years", () => {
  assert.equal(normalizeBatchIdentity("2023–27 CSE"), normalizeBatchIdentity("2023-2027 CSE"));
  assert.notEqual(normalizeBatchIdentity("2023-2027 CSE"), normalizeBatchIdentity("2024-2028 CSE"));
});

test("trainer batch creation and recoverable assignment stay scoped", async () => {
  const client = await pool.connect();
  const originalQuery = pool.query;
  const originalConnect = pool.connect;
  const schema = `trainer_batch_test_${process.pid}_${Date.now()}`;
  let server;
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    const baseSchema = fs.readFileSync(path.join(__dirname, "../sql/schema.updated.sql"), "utf8").split("-- Migrate legacy enum-backed skills")[0];
    await client.query(baseSchema);
    pool.query = (...args) => client.query(...args);
    pool.connect = async () => ({ query: (...args) => client.query(...args), release() {} });
    await client.query(`INSERT INTO users (user_id,email,password_hash,full_name,role) VALUES
      (1,'trainer1@test.invalid','unused','Trainer One','TRAINER'),
      (2,'trainer2@test.invalid','unused','Trainer Two','TRAINER')`);
    await client.query(`INSERT INTO academic_batches
      (academic_batch_id,name,department,academic_years,sections,trainer_ids,status)
      VALUES (1,'2023–2027 CSE','CSE','2023–2027','["A","B"]','["1"]','active'),
             (2,'2024–2028 CSE','CSE','2024–2028','["A"]','[]','active')`);
    await client.query(`SELECT setval(pg_get_serial_sequence('academic_batches','academic_batch_id'),2,true)`);
    await client.query(`INSERT INTO students (student_id,roll_no,full_name,email,academic_batch_id,batch,section)
      VALUES (1,'R1','Missing Section','one@test.invalid',1,'2023–2027 CSE',NULL),
             (2,'R2','Legacy Link','two@test.invalid',NULL,'2023–27 CSE','A')`);
    await client.query(`SELECT setval(pg_get_serial_sequence('students','student_id'),2,true)`);

    const express = require("express");
    const app = express();
    app.use(express.json());
    app.use("/api/v1", require("../src/services/students/routes/students.routes"));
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

    const created = await request("/batches", 1, "POST", {
      name: "2028–2032 CSE", startYear: 2028, endYear: 2032, sections: ["A", "B", "C"],
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const persisted = await client.query("SELECT trainer_ids,sections FROM academic_batches WHERE academic_batch_id=$1", [created.body.id]);
    assert.deepEqual(persisted.rows[0].trainer_ids, ["1"]);
    assert.deepEqual(persisted.rows[0].sections, ["A", "B", "C"]);
    assert.equal((await request("/batches", 1, "POST", {
      name: "Different name", startYear: 2028, endYear: 2032, sections: ["A"],
    })).status, 409);

    const candidates = await request("/batches/1/assignment-candidates", 1);
    assert.equal(candidates.status, 200);
    assert.deepEqual(candidates.body.map((student) => student.id).sort(), ["1", "2"]);
    const assigned = await request("/batches/1/assign-students", 1, "POST", { studentIds: ["1", "2"], section: "B" });
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
    assert.equal(assigned.body.assigned, 2);
    const repaired = await client.query("SELECT academic_batch_id::text,batch,section FROM students ORDER BY student_id");
    assert(repaired.rows.every((student) => student.academic_batch_id === "1" && student.batch === "2023–2027 CSE" && student.section === "B"));

    assert.equal((await request("/batches/1/assignment-candidates", 2)).status, 404);
    assert.equal((await request("/students", 2)).body.total, 0);
    const allBatches = await request("/batches?scope=all", 2);
    assert.equal(allBatches.body.length, 3);
    assert.equal(allBatches.body.find((batch) => batch.id === "2").assigned, false);
    assert.equal((await request("/batches/2/assign", 2, "POST")).status, 200);
    assert.deepEqual((await client.query("SELECT trainer_ids FROM academic_batches WHERE academic_batch_id=2")).rows[0].trainer_ids, ["2"]);
    const added = await request("/students", 2, "POST", { name: "New Student", email: "new@test.invalid", rollNumber: "R3", batchId: "2", section: "A", cgpa: 8.2 });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.equal(added.body.batchId, "2");
    assert.equal((await request("/students", 2)).body.total, 1);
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
