import express from "express";
import {
  signin,
  signup,
  signout,
  googleAuth,
  sendOtp,
  verifyOtp,
  resetPassword,
} from "../controllers/authcontroller.js";

const authRouter = express.Router();

authRouter.post("/signup", signup);
authRouter.post("/register", signup);
authRouter.post("/signin", signin);
authRouter.post("/login", signin);
authRouter.post("/signout", signout);
authRouter.post("/logout", signout);
authRouter.post("/send-otp", sendOtp);
authRouter.post("/verify-otp", verifyOtp);
authRouter.post("/reset-password", resetPassword);
authRouter.post("/google-auth", googleAuth);

export default authRouter;
