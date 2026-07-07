import express from "express";
import {
  saveHistory,
  getHistory,
  deleteHistory,
  clearHistory,
  getHistoryStats,
  getPublicReport,
} from "../controllers/historycontroller.js";
import isAuth from "../middlewares/isAuth.js";

const historyRouter = express.Router();

historyRouter.get("/public/:id", getPublicReport);
historyRouter.get("/stats", isAuth, getHistoryStats);
historyRouter.post("/save", isAuth, saveHistory);
historyRouter.get("/", isAuth, getHistory);
historyRouter.delete("/:id", isAuth, deleteHistory);
historyRouter.delete("/", isAuth, clearHistory);

export default historyRouter;
