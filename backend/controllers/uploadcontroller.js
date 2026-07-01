import { pg, asDocument } from "../config/database.js";
import uploadOnCloudinary from "../config/cloudinary.js";

// POST - Upload image
export const uploadImage = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: "No file provided" });
        }

        const { title, description } = req.body;

        if (!title) {
            return res.status(400).json({ message: "Title is required" });
        }

        // Upload to Cloudinary
        const imageUrl = await uploadOnCloudinary(req.file.path);

        if (!imageUrl) {
            return res.status(500).json({ message: "Error uploading image to Cloudinary" });
        }

        const newUpload = asDocument(await pg.upload.create({ data: {
            title, description, imageUrl, uploadedBy: req.userId || null
        } }));
        res.status(201).json({
            message: "Image uploaded successfully",
            data: newUpload
        });

    } catch (error) {
        console.error("Upload error:", error);
        res.status(500).json({ message: "Server error" });
    }
};

// GET - Fetch all uploaded images
export const getAllImages = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 10));
        const [rows, total] = await pg.$transaction([
            pg.upload.findMany({ include: { owner: { select: { id: true, fullname: true } } },
                take: limit, skip: (page - 1) * limit, orderBy: { createdAt: "desc" } }),
            pg.upload.count(),
        ]);
        const uploads = rows.map(({ owner, ...row }) => asDocument({ ...row, uploadedBy: asDocument(owner) }));
        res.status(200).json({
            message: "Images fetched successfully",
            total,
            page: parseInt(page),
            limit: parseInt(limit),
            pages: Math.ceil(total / limit),
            data: uploads
        });

    } catch (error) {
        console.error("Fetch error:", error);
        res.status(503).json({ message: "Uploads unavailable" });
    }
};
