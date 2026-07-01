import { pg, asDocument } from "../config/database.js";

export const getCurrentUser = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: "User ID not found" });
    }
    const user = asDocument(await pg.user.findUnique({ where: { id: userId }, select: { id: true, fullname: true, email: true, authProvider: true, createdAt: true } }));
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    return res.status(200).json({ success: true, user });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to fetch user" });
  }
};
