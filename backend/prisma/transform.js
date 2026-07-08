// Keep original document IDs so JWT subjects and shared report URLs survive.
export const collections = {
  user: ["users", "fullname email password authProvider"],
  history: ["histories", "userId input_type original_input verdict confidence explanation sources visual_inconsistencies ai_generation_indicators"],
  apiKey: ["apikeys", "userId name keyPrefix keyHash usageCount dailyLimit lastUsedAt isActive"],
  upload: ["uploads", "title description imageUrl cloudinaryId uploadedBy"],
};

export function transform(model, doc) {
  const row = { id: String(doc._id), createdAt: doc.createdAt || doc._id.getTimestamp() };
  row.updatedAt = doc.updatedAt || row.createdAt;
  for (const key of collections[model][1].split(" ")) {
    if (doc[key] != null) row[key] = doc[key];
  }
  if (model === "user") {
    row.email = row.email.trim().toLowerCase();
    row.authProvider ??= row.password ? "local" : "google";
  }
  for (const key of ["userId", "uploadedBy"]) if (row[key] != null) row[key] = String(row[key]);
  return row;
}

export function validate(rows) {
  const users = new Set(rows.user.map(u => u.id));
  if (new Set(rows.user.map(u => u.email)).size !== users.size) throw Error("Duplicate normalized emails");
  for (const [model, records] of Object.entries(rows)) {
    for (const row of records) {
      const owner = row.userId ?? row.uploadedBy;
      if ((owner != null || model === "apiKey") && !users.has(owner)) throw Error("Missing owner in " + model);
    }
  }
  if (new Set(rows.apiKey.map(k => k.keyHash)).size !== rows.apiKey.length) throw Error("Duplicate key hashes");
}
