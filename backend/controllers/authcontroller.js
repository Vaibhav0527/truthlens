import crypto from "crypto";
import validator from "validator";
import bcrypt from "bcrypt";
import { sendOtpMail } from "../utils/nodemailer.js";
import { userRepository } from "../repositories/userRepository.js";
import { verifyGoogleIdentity } from "../services/googleVerify.js";
import gentoken from "../utils/token.js";
import { logger } from "../utils/logger.js";

const getCookieOptions = (req) => {
  const isHttps =
    req.secure ||
    req.headers["x-forwarded-proto"] === "https" ||
    process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: isHttps ? "none" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
};

const sanitizeUser = (user) => ({
  _id: user.id,
  fullname: user.fullname,
  email: user.email,
  authProvider: user.authProvider || "local",
  createdAt: user.createdAt,
});

const signup = async (req, res) => {
  try {
    const { fullname, email, password } = req.body;

    if (!fullname?.trim() || !email?.trim() || !password) {
      return res.status(400).json({ success: false, message: "All fields are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!validator.isEmail(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address" });
    }

    if (password.length < 8) {
      return res.status(400).json({ success: false, message: "Password must be at least 8 characters" });
    }

    const existingUser = await userRepository.findByEmail(normalizedEmail);
    if (existingUser) {
      return res.status(409).json({ success: false, message: "An account with this email already exists" });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const user = await userRepository.create({
      fullname: fullname.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      authProvider: "local",
    });

    const token = await gentoken(user.id);
    res.cookie("token", token, getCookieOptions(req));

    return res.status(201).json({ success: true, token, user: sanitizeUser(user) });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({ success: false, message: "Email already exists" });
    }
    logger.error("signup_error", { error: error.message });
    return res.status(500).json({ success: false, message: "Account request failed" });
  }
};

const signin = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email?.trim() || !password) {
      return res.status(400).json({ success: false, message: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await userRepository.findByEmail(normalizedEmail);

    if (!user) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    if (!user.password) {
      return res.status(400).json({
        success: false,
        message: "This account uses Google Sign-In. Please continue with Google.",
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    const token = await gentoken(user.id);
    res.cookie("token", token, getCookieOptions(req));

    return res.status(200).json({ success: true, token, user: sanitizeUser(user) });
  } catch (error) {
    logger.error("signin_error", { error: error.message });
    return res.status(500).json({ success: false, message: "Account request failed" });
  }
};

const signout = async (req, res) => {
  try {
    const opts = getCookieOptions(req);
    res.clearCookie("token", {
      httpOnly: opts.httpOnly,
      secure: opts.secure,
      sameSite: opts.sameSite,
    });
    return res.status(200).json({ success: true, message: "Signed out successfully" });
  } catch {
    return res.status(500).json({ success: false, message: "Account request failed" });
  }
};

const googleAuth = async (req, res) => {
  try {
    const verified = await verifyGoogleIdentity(req.body || {});
    if (!verified.ok) {
      return res.status(verified.status).json({ success: false, message: verified.message });
    }

    let user = await userRepository.findByEmail(verified.email);
    if (!user) {
      user = await userRepository.create({
        fullname: verified.fullname,
        email: verified.email,
        authProvider: "google",
      });
    }

    const token = await gentoken(user.id);
    res.cookie("token", token, getCookieOptions(req));

    return res.status(200).json({ success: true, token, user: sanitizeUser(user) });
  } catch (error) {
    logger.error("google_auth_error", { error: error.message });
    return res.status(500).json({ success: false, message: "Account request failed" });
  }
};

const sendOtp = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email?.trim()) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }
    const user = await userRepository.findByEmail(email.trim().toLowerCase());
    if (!user) {
      return res.status(404).json({ success: false, message: "User does not exist." });
    }
    const otp = crypto.randomInt(100000, 999999).toString();
    const otpExpires = new Date(Date.now() + 5 * 60 * 1000);
    await userRepository.setOtp(user.id, otp, otpExpires);
    await sendOtpMail(user.email, otp);
    return res.status(200).json({ success: true, message: "OTP sent successfully" });
  } catch (error) {
    logger.error("send_otp_error", { error: error.message });
    return res.status(500).json({ success: false, message: "Account request failed" });
  }
};

const verifyOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email?.trim() || !otp) {
      return res.status(400).json({ success: false, message: "Email and OTP are required" });
    }
    const user = await userRepository.findByEmail(email.trim().toLowerCase());
    if (!user || user.resetOtp !== String(otp).trim() || !user.otpExpires || user.otpExpires < new Date()) {
      return res.status(400).json({ success: false, message: "Invalid or expired OTP" });
    }
    const verified = await userRepository.verifyOtpAtomic(user.id, String(otp).trim());
    if (!verified.count) {
      return res.status(400).json({ success: false, message: "OTP expired" });
    }
    return res.status(200).json({ success: true, message: "OTP verified successfully" });
  } catch (error) {
    logger.error("verify_otp_error", { error: error.message });
    return res.status(500).json({ success: false, message: "Account request failed" });
  }
};

const resetPassword = async (req, res) => {
  try {
    const { email, newPassword } = req.body;
    if (!email?.trim() || !newPassword || newPassword.length < 8) {
      return res.status(400).json({ success: false, message: "Valid email and password (min 8 chars) required" });
    }
    const user = await userRepository.findByEmail(email.trim().toLowerCase());
    if (!user || !user.isOtpVerified || (user.otpExpires && user.otpExpires < new Date(Date.now() - 15 * 60 * 1000))) {
      return res.status(400).json({ success: false, message: "OTP verification required" });
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await userRepository.updateById(user.id, {
      password: hashedPassword,
      isOtpVerified: false,
      resetOtp: null,
      otpExpires: null,
    });
    return res.status(200).json({ success: true, message: "Password reset successfully" });
  } catch (error) {
    logger.error("reset_password_error", { error: error.message });
    return res.status(500).json({ success: false, message: "Account request failed" });
  }
};

export { signup, signin, signout, googleAuth, sendOtp, verifyOtp, resetPassword };
