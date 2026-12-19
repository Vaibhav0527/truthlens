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
import { validateSignup, validateSignin } from "../validators/schemas.js";

const authRouter = express.Router();

authRouter.post("/signup", validateSignup, signup);
authRouter.post("/register", validateSignup, signup);
authRouter.post("/signin", validateSignin, signin);
authRouter.post("/login", validateSignin, signin);
authRouter.post("/signout", signout);
authRouter.post("/logout", signout);
authRouter.post("/send-otp", sendOtp);
authRouter.post("/verify-otp", verifyOtp);
authRouter.post("/reset-password", resetPassword);
authRouter.post("/google-auth", googleAuth);

export default authRouter;
