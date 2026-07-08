import express from "express";
import isAuth from "../middlewares/isAuth.js";
import { listApiKeys, createApiKey, revokeApiKey } from "../controllers/apikeycontroller.js";

const apiKeyRouter = express.Router();

apiKeyRouter.get("/", isAuth, listApiKeys);
apiKeyRouter.post("/", isAuth, createApiKey);
apiKeyRouter.delete("/:id", isAuth, revokeApiKey);

export default apiKeyRouter;
