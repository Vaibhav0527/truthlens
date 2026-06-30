import express from "express";
import cors from "cors";
import helmet from "helmet";
import "dotenv/config";
import connectDB from "./config/database.js";
import newsRouter from "./routes/news.js";
import cookieParser from "cookie-parser";
import authRouter from "./routes/authroutes.js";
import userRouter from "./routes/userroutes.js";
import historyRouter from "./routes/historyroutes.js";
import uploadRouter from "./routes/uploadroutes.js";
import apiKeyRouter from "./routes/apikeyroutes.js";
import { verifyWithApiKey } from "./controllers/apikeycontroller.js";
import { authLimiter, v1ApiLimiter } from "./middlewares/rateLimiter.js";

// Global error handlers to prevent crashes
process.on('unhandledRejection', (reason, promise) => {
  console.error('⚠ Unhandled Rejection:', reason?.message || reason);
});

process.on('uncaughtException', (error) => {
  console.error('⚠ Uncaught Exception:', error.message);
});





const app = express();
const port = process.env.PORT || 4000;

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cors({
  origin: true,
  credentials: true,
}));
app.use(cookieParser());

try {
  await connectDB();
} catch {
  console.error("PostgreSQL unavailable. Check DATABASE_URL and apply Prisma migrations.");
  process.exit(1);
}

app.use("/api/news", newsRouter);
app.use("/api/auth", authLimiter, authRouter);
app.use("/api/user", userRouter);
app.use("/api/history", historyRouter);
app.use("/api/u", uploadRouter);
app.use("/api/keys", apiKeyRouter);
app.post("/api/v1/verify", v1ApiLimiter, verifyWithApiKey);

app.get("/", (req, res) => {
  res.send("API WORKING");
});

app.listen(port, () => console.log("Server started on port", port));
