const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { pool } = require("../src/config/db");

test("only Trainer and Student accounts can authenticate or restore a session", async () => {
  const originalQuery = pool.query;
  const hash = await bcrypt.hash("SecurePassword123", 4);
  const users = [
    { user_id: 1, email: "trainer@test.invalid", password_hash: hash, full_name: "Trainer", role: "TRAINER", title: "Trainer", status: "active", auth_version: 0 },
    { user_id: 2, email: "student@test.invalid", password_hash: hash, full_name: "Student", role: "STUDENT", title: "Student", status: "active", auth_version: 0, student_id: 9 },
    { user_id: 3, email: "admin@test.invalid", password_hash: hash, full_name: "Admin", role: "ADMIN", title: "Admin", status: "active", auth_version: 0 },
  ];
  pool.query = async (sql, params = []) => {
    if (/lower\(btrim\(u\.email\)\)/.test(sql)) return { rows: users.filter((user) => user.email === params[0]) };
    if (/WHERE u\.user_id = \$1/.test(sql)) return { rows: users.filter((user) => user.user_id === Number(params[0])) };
    return { rows: [], rowCount: 0 };
  };
  const express = require("express");
  const cookieParser = require("cookie-parser");
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/v1", require("../src/services/auth/routes/auth.routes"));
  app.use(require("../src/middleware/error.middleware").errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const login = async (email) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/auth/login`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "SecurePassword123" }),
      });
      return response.status;
    };
    assert.equal(await login("trainer@test.invalid"), 200);
    assert.equal(await login("student@test.invalid"), 200);
    assert.equal(await login("admin@test.invalid"), 401);

    const token = jwt.sign({ userId: 3, authVersion: 0 }, process.env.JWT_SECRET || "placepro-dev-secret");
    const adminSession = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(adminSession.status, 401);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    pool.query = originalQuery;
  }
});
