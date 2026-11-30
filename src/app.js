import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import { verifyToken } from "./middleware/authMiddleware.js";

import categoryRoutes from "./routes/categoryRoutes.js";
import itemRoutes from "./routes/itemRoutes.js";
import saleRoutes from "./routes/saleRoutes.js";
import billRoutes from "./routes/billRoutes.js";

const app = express();

// ===============================
// SECURITY / PROXY SETTINGS
// ===============================

// Behind Vercel (or any reverse proxy) the real client IP is in
// X-Forwarded-For. Without this, every visitor shares the proxy's IP and the
// rate limiter would count them all together.
app.set("trust proxy", 1);
app.disable("x-powered-by");

// Secure HTTP headers (this is a JSON API, so lock everything down)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
    referrerPolicy: { policy: "no-referrer" },
  })
);

// Restrict CORS to known frontend origin(s) only.
// Set FRONTEND_URL (or comma-separated ALLOWED_ORIGINS) in your environment.
const allowedOrigins = (
  process.env.ALLOWED_ORIGINS ||
  process.env.FRONTEND_URL ||
  "http://localhost:5173"
)
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Non-browser requests (curl, health checks) send no Origin header.
      // They still can't do anything without a valid admin token.
      if (!origin) return callback(null, true);

      if (allowedOrigins.includes(origin)) return callback(null, true);

      return callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 86400, // browsers cache the preflight for a day -> fewer round trips
  })
);

// Small body limit: a bill/product JSON is tiny. (Image uploads go through
// multer, which has its own 2 MB limit.)
app.use(express.json({ limit: "50kb" }));

// General rate limit: applies to every /api/* route.
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests, please try again later.",
  },
});

app.use("/api", apiLimiter);

// Stricter limit for the auth-check endpoint (login flow)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many authentication attempts, please try again later.",
  },
});

// Stricter limit for anything that changes data
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === "GET" || req.method === "OPTIONS",
  message: {
    success: false,
    message: "Too many changes, please slow down.",
  },
});

// Never let browsers/CDNs keep authenticated API responses
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// ===============================
// API ROUTES
// ===============================

app.use("/api/categories", writeLimiter, categoryRoutes);
app.use("/api/items", writeLimiter, itemRoutes);
app.use("/api/sales", writeLimiter, saleRoutes);
app.use("/api/bills", writeLimiter, billRoutes);

// ===============================
// HEALTH CHECK (public, reveals nothing)
// ===============================

app.get("/", (req, res) => {
  res.json({ success: true, message: "Cafe backend is running" });
});

// ===============================
// ADMIN AUTH CHECK (used by the login screen)
// ===============================

app.get("/api/admin/test", authLimiter, verifyToken, (req, res) => {
  res.json({
    success: true,
    message: "Admin authentication successful",
    user: { uid: req.user.uid, email: req.user.email },
  });
});

// ===============================
// 404 + ERROR HANDLING
// ===============================

app.use((req, res) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

// Central error handler: JSON only, no stack traces or internals leaked.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.message === "Not allowed by CORS") {
    return res.status(403).json({ success: false, message: "Origin not allowed" });
  }

  // multer upload errors (too large, wrong type, too many files)
  if (err.name === "MulterError" || /image files|JPG, PNG/.test(err.message || "")) {
    return res.status(400).json({
      success: false,
      message:
        err.code === "LIMIT_FILE_SIZE"
          ? "Image must be 2 MB or smaller"
          : err.message || "Invalid upload",
    });
  }

  // Malformed / oversized JSON
  if (err.type === "entity.parse.failed" || err.type === "entity.too.large") {
    return res.status(400).json({ success: false, message: "Invalid request body" });
  }

  console.error("Unhandled error:", err);
  res.status(500).json({ success: false, message: "Something went wrong" });
});

export default app;