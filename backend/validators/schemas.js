import validator from "validator";

export function validateSignup(req, res, next) {
  const { fullname, email, password } = req.body || {};
  if (!fullname?.trim() || !email?.trim() || !password) {
    return res.status(400).json({ success: false, message: "All fields are required" });
  }
  if (!validator.isEmail(email.trim())) {
    return res.status(400).json({ success: false, message: "Enter a valid email address" });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ success: false, message: "Password must be at least 8 characters" });
  }
  next();
}

export function validateSignin(req, res, next) {
  const { email, password } = req.body || {};
  if (!email?.trim() || !password) {
    return res.status(400).json({ success: false, message: "Email and password are required" });
  }
  next();
}

export function validateHistorySave(req, res, next) {
  const { input_type, verdict } = req.body || {};
  const allowed = new Set(["text", "image", "ai_image", "voice"]);
  if (input_type && !allowed.has(String(input_type))) {
    return res.status(400).json({ success: false, message: "Invalid input_type" });
  }
  if (verdict !== undefined && typeof verdict !== "string") {
    return res.status(400).json({ success: false, message: "verdict must be a string" });
  }
  next();
}

export function validateVerifyApiPayload(req, res, next) {
  const { claim, url } = req.body || {};
  if (!claim && !url) {
    return res.status(400).json({ success: false, message: "Provide either 'claim' or 'url' in request body" });
  }
  if (url && !validator.isURL(String(url), { protocols: ["http", "https"], require_protocol: true })) {
    return res.status(400).json({ success: false, message: "Invalid http/https URL" });
  }
  next();
}
