const ALLOWED_ROUTES = [
  { methods: ["GET", "POST"], pattern: /^\/auth(?:\/|$)/ },
  { methods: ["PATCH"], pattern: /^\/auth\/change-password$/ },
  { methods: ["GET"], pattern: /^\/dashboard$/ },
  { methods: ["GET", "POST"], pattern: /^\/students$/ },
  { methods: ["GET"], pattern: /^\/students\/[^/]+$/ },
  { methods: ["GET"], pattern: /^\/students\/[^/]+\/assessments$/ },
  { methods: ["GET"], pattern: /^\/me\/(?:student|assessments)$/ },
  { methods: ["GET"], pattern: /^\/assessments(?:\/[^/]+)?$/ },
  { methods: ["POST"], pattern: /^\/assessment-imports\/preview$/ },
  { methods: ["POST"], pattern: /^\/assessment-imports\/[^/]+\/confirm$/ },
  { methods: ["GET", "POST"], pattern: /^\/companies$/ },
  { methods: ["GET", "PATCH"], pattern: /^\/companies\/[^/]+$/ },
  { methods: ["POST"], pattern: /^\/companies\/[^/]+\/(?:matches|shortlist-export)$/ },
  { methods: ["GET", "POST"], pattern: /^\/batches$/ },
  { methods: ["GET"], pattern: /^\/(?:skills|domains)$/ },
  { methods: ["GET"], pattern: /^\/batches\/[^/]+(?:\/stats|\/assignment-candidates)?$/ },
  { methods: ["POST"], pattern: /^\/batches\/[^/]+\/(?:assign|assign-students)$/ },
];

function evaluationScope(req, res, next) {
  const pathname = new URL(req.originalUrl, "http://placepro.local").pathname.replace(/^\/api\/v1/, "");
  const allowed = ALLOWED_ROUTES.some(
    (route) => route.methods.includes(req.method) && route.pattern.test(pathname),
  );

  if (allowed) return next();

  return res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "Route not found.",
    },
  });
}

module.exports = { evaluationScope };
